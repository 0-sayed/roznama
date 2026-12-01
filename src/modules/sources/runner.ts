import { and, desc, eq } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import type { Logger } from 'pino';
import { getPool, type getDb } from '../../server/db/client';
import { sources, sourceRuns } from '../../server/db/schema';
import { addDays, riyadhDay } from './dates';
import { commitCompleteSnapshot, finishIncompleteRun } from './ingest';
import { readIstitlaa } from './istitlaa';
import {
  beginSourceRun,
  readUqnHistory,
  type StartedSourceRun,
} from './repository';
import { readUqn } from './uqn';
import type { PortalGet, RunMode, SourceId } from './types';

const sourceIds = ['uqn', 'istitlaa'] as const;
const lockKeys = { uqn: 1, istitlaa: 2 };
const lockNamespace = 71002;
const hour = 3_600_000;
const grace = hour;
const firstSlot = 'T07:30:00+03:00';
const secondSlot = 'T17:30:00+03:00';

function slotsAt(now: Date) {
  const today = riyadhDay(now);
  const morning = new Date(today + firstSlot);
  const evening = new Date(today + secondSlot);
  if (now >= evening)
    return { last: evening, next: new Date(addDays(today, 1) + firstSlot) };
  if (now >= morning) return { last: morning, next: evening };
  return { last: new Date(addDays(today, -1) + secondSlot), next: morning };
}

type Status =
  'locked' | 'completed' | 'blocked' | 'succeeded' | 'incomplete' | 'failed';
interface FetchOptions {
  databaseUrl: string;
  mode: RunMode;
  now: () => Date;
  getForSource: (source: SourceId, signal: AbortSignal) => PortalGet;
  log: Pick<Logger, 'info' | 'warn' | 'error'>;
}

async function lockedFetch(
  client: PoolClient,
  source: SourceId,
  slot: Date,
  signal: AbortSignal,
  options: FetchOptions,
): Promise<Status> {
  const { mode, now, getForSource, log } = options;
  let run: StartedSourceRun | undefined;
  try {
    const selection = await beginSourceRun(client, source, mode, slot, now());
    if (selection.status !== 'started') return selection.status;
    run = selection.run;
    const transport = getForSource(source, signal);
    const history = source === 'uqn' ? await readUqnHistory(client) : [];
    const result =
      source === 'uqn'
        ? await readUqn(transport, {
            rssIds: selection.coverage.rssIds,
            widgetCount: selection.coverage.widgetCount,
            retained: new Map(history.map((item) => [item.externalId, item])),
            auditIds: history.slice(0, 2).map((item) => item.externalId),
          })
        : await readIstitlaa(transport, { today: riyadhDay(run.startedAt) });
    signal.throwIfAborted();
    const finishedAt = now();
    for (const warning of result.warnings) {
      log.warn(
        { event: 'source.warning', source, runId: run.id, warning },
        'Source evidence warning',
      );
    }
    if (!result.complete) {
      if (
        !result.retryAt &&
        (result.reason === 'timeout' || result.reason === 'upstream_error')
      ) {
        result.retryAt = slotsAt(finishedAt).next;
      }
      await finishIncompleteRun(client, run, result, finishedAt);
      log.warn(
        {
          event: 'source.incomplete',
          source,
          runId: run.id,
          issue: result.reason,
        },
        'Source fetch incomplete',
      );
      return 'incomplete';
    }
    const counts = await commitCompleteSnapshot(
      client,
      run,
      result,
      finishedAt,
    );
    log.info(
      {
        event: 'source.committed',
        source,
        runId: run.id,
        counts,
        mode: run.mode,
      },
      'Source fetch committed',
    );
    return 'succeeded';
  } catch {
    if (run && !signal.aborted) {
      await finishIncompleteRun(
        client,
        run,
        { reason: 'internal' },
        now(),
      ).catch(() => undefined);
    }
    log.error(
      { event: 'source.failed', source, runId: run?.id },
      'Source fetch failed',
    );
    return 'failed';
  }
}

async function runSource(
  source: SourceId,
  slot: Date,
  options: FetchOptions,
): Promise<Status> {
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
  };
  const params = [lockNamespace, lockKeys[source]];
  let client: PoolClient | undefined;
  let locked = false;
  let discard = false;
  try {
    client = await getPool(options.databaseUrl).connect();
    client.on('error', abort);
    client.on('end', abort);
    const response = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1, $2) as locked',
      params,
    );
    locked = response.rows[0]?.locked === true;
    if (!locked) return 'locked';
    return await lockedFetch(client, source, slot, controller.signal, options);
  } catch {
    discard = true;
    options.log.error(
      { event: 'source.lock_failed', source },
      'Source lock operation failed',
    );
    return 'failed';
  } finally {
    if (client) {
      if (locked && !controller.signal.aborted) {
        try {
          const result = await client.query<{ unlocked: boolean }>(
            'select pg_advisory_unlock($1, $2) as unlocked',
            params,
          );
          discard ||= result.rows[0]?.unlocked !== true;
        } catch {
          discard = true;
        }
      }
      client.removeListener('error', abort);
      client.removeListener('end', abort);
      client.release(discard || controller.signal.aborted);
    }
  }
}

export async function runSourceFetches(options: FetchOptions) {
  const { last } = slotsAt(options.now());
  const results: Record<SourceId, Status> = {
    uqn: 'failed',
    istitlaa: 'failed',
  };
  for (const source of sourceIds) {
    const status = await runSource(source, last, options);
    results[source] = status;
    if (status !== 'succeeded')
      options.log.info(
        { event: 'source.outcome', source, status },
        'Source fetch outcome',
      );
  }
  return {
    sources: results,
    ok: Object.values(results).every(
      (state) =>
        state === 'succeeded' || state === 'completed' || state === 'locked',
    ),
  };
}

export async function readSourceHealth(
  db: ReturnType<typeof getDb>,
  now: Date,
) {
  const { last: settledSlot } = slotsAt(new Date(now.getTime() - grace));
  const rows = await db.select().from(sources);
  return Promise.all(
    rows.map(async (row) => {
      const [lastRun] = await db
        .select()
        .from(sourceRuns)
        .where(eq(sourceRuns.sourceId, row.id))
        .orderBy(desc(sourceRuns.startedAt), desc(sourceRuns.attempt))
        .limit(1);
      const [slot] = await db
        .select({ finishedAt: sourceRuns.finishedAt })
        .from(sourceRuns)
        .where(
          and(
            eq(sourceRuns.sourceId, row.id),
            eq(sourceRuns.scheduledSlot, settledSlot),
            eq(sourceRuns.outcome, 'succeeded'),
          ),
        );
      const finish = slot?.finishedAt?.getTime();
      const schedule =
        finish == null
          ? 'missed'
          : finish > settledSlot.getTime() + grace
            ? 'late'
            : 'on_time';
      return {
        source: row.id,
        schedule,
        scheduledSlot: settledSlot,
        lastRun: lastRun ?? null,
        lastSuccessAt: row.lastSuccessAt,
        blockedUntil: row.blockedUntil,
        stale:
          !row.lastSuccessAt ||
          now.getTime() - row.lastSuccessAt.getTime() > 18 * hour,
      };
    }),
  );
}
