import { desc, eq, sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import type { Logger } from 'pino';
import { getPool, getDb } from '../../server/db/client';
import { withReminderFetchBatch } from '../reminders/batches';
import { sources, sourceRuns } from '../../server/db/schema';
import { addDays, riyadhDay } from './dates';
import { portalRequestSpacingMs, type PortalRequestPacing } from './http';
import { commitCompleteSnapshot, finishIncompleteRun } from './ingest';
import { readIstitlaa } from './istitlaa';
import {
  beginSourceRun,
  hasSourceFetchRequests,
  readTrackedConsultations,
  readUqnHistory,
  recordSourceRequest,
  reserveSourceRequest,
  sourceClientDb,
  successfulSourceSlot,
  type StartedSourceRun,
} from './repository';
import { readUqn } from './uqn';
import type { FetchIntent, PortalGet, RunMode, SourceId } from './types';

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
  | 'locked'
  | 'completed'
  | 'blocked'
  | 'succeeded'
  | 'incomplete'
  | 'failed'
  | 'no_request';
interface FetchOptions {
  databaseUrl: string;
  mode: RunMode;
  intent?: FetchIntent;
  now: () => Date;
  getForSource: (
    source: SourceId,
    signal: AbortSignal,
    pacing: PortalRequestPacing,
  ) => PortalGet;
  log: Pick<Logger, 'info' | 'warn' | 'error'>;
}

async function lockedFetch(
  client: PoolClient,
  source: SourceId,
  slot: Date,
  signal: AbortSignal,
  options: FetchOptions & { reminderBatchId: string },
): Promise<Status> {
  const { mode, now, getForSource, log } = options;
  let run: StartedSourceRun | undefined;
  try {
    const selection = await beginSourceRun(
      client,
      source,
      mode,
      slot,
      now(),
      options.reminderBatchId,
      options.intent,
    );
    if (selection.status !== 'started') return selection.status;
    run = selection.run;
    const transport = getForSource(source, signal, {
      async wait() {
        const delay = await reserveSourceRequest(
          client,
          source,
          portalRequestSpacingMs,
        );
        if (delay > 0) await sleep(delay, undefined, { signal });
      },
      async record() {
        // Include responses and network errors close to a lock handoff.
        if (!signal.aborted) await recordSourceRequest(client, source);
      },
    });
    const result =
      source === 'uqn'
        ? await readUqn(transport, {
            ...selection.coverage,
            ...(await readUqnHistory(client, selection.coverage)),
          })
        : await readIstitlaa(transport, {
            today: riyadhDay(run.startedAt),
            now,
            trackedActive: await readTrackedConsultations(client),
          });
    signal.throwIfAborted();
    const finishedAt = now();
    for (const warning of result.warnings) {
      log.warn(
        { event: 'source.warning', source, runId: run.id, warning },
        'Source evidence warning',
      );
    }
    if (!result.complete) {
      if (result.reason === 'timeout' || result.reason === 'upstream_error') {
        const nextSlot = slotsAt(finishedAt).next;
        if (!result.retryAt || result.retryAt < nextSlot)
          result.retryAt = nextSlot;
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
  options: FetchOptions & { reminderBatchId: string },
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
    for (;;) {
      const response = await client.query<{ locked: boolean }>(
        'select pg_try_advisory_lock($1, $2) as locked',
        params,
      );
      locked = response.rows[0]?.locked === true;
      if (locked) break;
      if (options.mode === 'normal') {
        const [covered] = await sourceClientDb(client)
          .select({ id: sourceRuns.id })
          .from(sourceRuns)
          .where(successfulSourceSlot(source, slot));
        if (covered) return 'completed';
      }
      if (options.intent !== 'scheduled') return 'locked';
      // Keep this slot until the lock holder either covers it or exits.
      // The scheduled service sets the total time budget.
      await sleep(portalRequestSpacingMs, undefined, {
        signal: controller.signal,
      });
    }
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
  if (
    options.intent === 'claim-only' &&
    !(await hasSourceFetchRequests(getDb(options.databaseUrl)))
  ) {
    return {
      sources: { uqn: 'no_request', istitlaa: 'no_request' } as Record<
        SourceId,
        Status
      >,
      ok: true,
    };
  }
  return withReminderFetchBatch(
    getPool(options.databaseUrl),
    options.now,
    (reminderBatchId) => runFetchBatch({ ...options, reminderBatchId }),
  );
}

async function runFetchBatch(
  options: FetchOptions & { reminderBatchId: string },
) {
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
        state === 'succeeded' ||
        state === 'completed' ||
        (options.intent === 'claim-only' &&
          (state === 'no_request' ||
            state === 'blocked' ||
            state === 'locked')),
    ),
  };
}

export async function readSourceHealth(
  db: ReturnType<typeof getDb>,
  now: Date,
) {
  const { last: settledSlot } = slotsAt(new Date(now.getTime() - grace));
  const lastRun = db
    .select()
    .from(sourceRuns)
    .where(eq(sourceRuns.sourceId, sources.id))
    .orderBy(desc(sourceRuns.startedAt), desc(sourceRuns.attempt))
    .limit(1)
    .as('last_run');
  const slot = db
    .select({ finishedAt: sourceRuns.finishedAt })
    .from(sourceRuns)
    .where(successfulSourceSlot(sources.id, settledSlot))
    .as('covered_slot');
  const rows = await db
    .select()
    .from(sources)
    .leftJoinLateral(lastRun, sql`true`)
    .leftJoinLateral(slot, sql`true`);
  return rows.map(({ sources: row, last_run: lastRun, covered_slot: slot }) => {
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
  });
}
