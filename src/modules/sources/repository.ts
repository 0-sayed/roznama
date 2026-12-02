import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import type { getDb } from '../../server/db/client';
import * as schema from '../../server/db/schema';
import {
  events,
  sourceFetchRequests,
  sourceItems,
  sourceRuns,
  sources,
} from '../../server/db/schema';
import type { FetchIntent, RunMode, SourceId, SourceCoverage } from './types';

export type StartedSourceRun = typeof sourceRuns.$inferSelect;

export function sourceClientDb(client: PoolClient) {
  return drizzle(client, { schema });
}

export async function reserveSourceRequest(
  client: PoolClient,
  source: SourceId,
  spacing: number,
) {
  const { rows } = await client.query<{ delay: number }>(
    `update sources
     set last_request_at = greatest(clock_timestamp(), last_request_at + $2 * interval '1 millisecond')
     where id = $1
     returning greatest(0, extract(epoch from last_request_at - clock_timestamp()) * 1000)::double precision as delay`,
    [source, spacing],
  );
  if (!rows[0]) throw new Error('Missing source pacing state');
  return Math.ceil(rows[0].delay);
}

export async function recordSourceRequest(
  client: PoolClient,
  source: SourceId,
) {
  await client.query(
    'update sources set last_request_at = greatest(last_request_at, clock_timestamp()) where id = $1',
    [source],
  );
}

const activeRequest = (source: SourceId) =>
  and(
    eq(sourceFetchRequests.sourceId, source),
    inArray(sourceFetchRequests.state, ['pending', 'claimed']),
  );

export const successfulSourceSlot = (
  source: SourceId | typeof sources.id,
  slot: Date,
) =>
  and(
    eq(sourceRuns.sourceId, source),
    eq(sourceRuns.scheduledSlot, slot),
    eq(sourceRuns.outcome, 'succeeded'),
  );

export async function hasSourceFetchRequests(db: ReturnType<typeof getDb>) {
  const [request] = await db
    .select({ id: sourceFetchRequests.id })
    .from(sourceFetchRequests)
    .where(inArray(sourceFetchRequests.state, ['pending', 'claimed']))
    .limit(1);
  return Boolean(request);
}

export async function beginSourceRun(
  client: PoolClient,
  sourceId: SourceId,
  mode: RunMode,
  slot: Date,
  startedAt: Date,
  reminderBatchId?: string,
  intent?: FetchIntent,
) {
  return sourceClientDb(client).transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(sources)
      .where(eq(sources.id, sourceId));
    if (!source) throw new Error('Missing source seed');
    if (source.blockedUntil && source.blockedUntil > startedAt)
      return { status: 'blocked' } as const;
    const abandoned = await tx
      .update(sourceRuns)
      .set({ outcome: 'interrupted', finishedAt: startedAt })
      .where(
        and(
          eq(sourceRuns.sourceId, sourceId),
          eq(sourceRuns.outcome, 'running'),
        ),
      )
      .returning();
    for (const attempt of abandoned) {
      if (!attempt.requestId) continue;
      const exhausted = attempt.attempt >= 2;
      await tx
        .update(sourceFetchRequests)
        .set({
          state: exhausted ? 'failed' : 'pending',
          claimedAt: null,
          finishedAt: exhausted ? startedAt : null,
        })
        .where(
          and(
            eq(sourceFetchRequests.id, attempt.requestId),
            eq(sourceFetchRequests.state, 'claimed'),
          ),
        );
    }
    const [request] =
      mode === 'normal'
        ? await tx
            .select()
            .from(sourceFetchRequests)
            .where(activeRequest(sourceId))
            .for('update')
        : [];
    if (intent === 'claim-only' && !request)
      return { status: 'no_request' } as const;
    const [covered] =
      mode === 'normal'
        ? await tx
            .select({ id: sourceRuns.id })
            .from(sourceRuns)
            .where(successfulSourceSlot(sourceId, slot))
        : [];
    if (covered && !request) return { status: 'completed' } as const;
    const trigger = request
      ? 'manual'
      : mode === 'silent'
        ? 'backfill'
        : 'scheduled';
    const runKey = request
      ? 'manual:' + request.id
      : trigger + ':' + slot.toISOString();
    const [prior] = await tx
      .select({ attempt: sourceRuns.attempt, outcome: sourceRuns.outcome })
      .from(sourceRuns)
      .where(
        and(eq(sourceRuns.sourceId, sourceId), eq(sourceRuns.runKey, runKey)),
      )
      .orderBy(desc(sourceRuns.attempt))
      .limit(1);
    if (prior?.outcome === 'succeeded') return { status: 'completed' } as const;
    const attempt = (prior?.attempt ?? 0) + 1;
    if (attempt > 2) return { status: 'failed' } as const;
    if (request) {
      await tx
        .update(sourceFetchRequests)
        .set({ state: 'claimed', claimedAt: startedAt })
        .where(eq(sourceFetchRequests.id, request.id));
    }
    const [run] = await tx
      .insert(sourceRuns)
      .values({
        sourceId,
        runKey,
        reminderBatchId,
        attempt,
        trigger,
        requestId: request?.id,
        scheduledSlot: mode === 'normal' && !covered ? slot : null,
        mode:
          !source.lastSuccessAt || (request?.mode ?? mode) === 'silent'
            ? 'silent'
            : 'normal',
        outcome: 'running',
        startedAt,
      })
      .returning();
    if (!run) throw new Error('Source run creation returned no row');
    await tx
      .update(sources)
      .set({ lastAttemptAt: startedAt })
      .where(eq(sources.id, sourceId));
    return { status: 'started', run, coverage: source.coverage } as const;
  });
}

export async function readUqnHistory(
  client: PoolClient,
  coverage: SourceCoverage,
) {
  const rows = await sourceClientDb(client)
    .select()
    .from(sourceItems)
    .where(eq(sourceItems.sourceId, 'uqn'))
    .orderBy(asc(sourceItems.externalId));
  const history = rows.flatMap(
    ({ evidence, entity, externalId, officialUrl, taxonomyId, title }) =>
      evidence.source === 'uqn'
        ? [{ ...evidence, externalId, officialUrl, taxonomyId, title, entity }]
        : [],
  );
  const firstAudit =
    history.findIndex(({ externalId }) => externalId === coverage.auditCursor) +
    1;
  const audit = history.slice(firstAudit, firstAudit + 2);
  audit.push(...history.slice(0, Math.min(firstAudit, 2 - audit.length)));
  return {
    retained: new Map(history.map((item) => [item.externalId, item])),
    auditIds: audit.map(({ externalId }) => externalId),
  };
}

export async function readTrackedConsultations(client: PoolClient) {
  const rows = await sourceClientDb(client)
    .select({ externalId: sourceItems.externalId })
    .from(sourceItems)
    .innerJoin(events, eq(events.sourceItemId, sourceItems.id))
    .where(
      and(
        eq(sourceItems.sourceId, 'istitlaa'),
        eq(events.type, 'consultation_close'),
        eq(events.schedulable, true),
      ),
    );
  return new Set(rows.map(({ externalId }) => externalId));
}

export async function enqueueSourceFetch(
  db: ReturnType<typeof getDb>,
  input: { source: SourceId; mode: RunMode },
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const [inserted] = await db
      .insert(sourceFetchRequests)
      .values({ sourceId: input.source, mode: input.mode })
      .onConflictDoNothing()
      .returning({ id: sourceFetchRequests.id });
    if (inserted) return { status: 'queued', requestId: inserted.id } as const;
    const [pending] = await db
      .select({ id: sourceFetchRequests.id, mode: sourceFetchRequests.mode })
      .from(sourceFetchRequests)
      .where(activeRequest(input.source));
    if (pending)
      return pending.mode === input.mode
        ? ({ status: 'queued', requestId: pending.id } as const)
        : ({ status: 'conflict' } as const);
  }
  throw new Error('Source request queue changed too often');
}
