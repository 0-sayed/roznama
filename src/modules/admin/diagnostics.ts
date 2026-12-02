import { and, inArray, lt, min, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { getDb } from '../../server/db/client';
import { sourceFetchRequests, sourceItems } from '../../server/db/schema';
import { logger, safeFailure } from '../../server/logging';
import { readDispatchHealth } from '../reminders/health';
import { readSourceHealth } from '../sources/runner';

const outcome = z.enum([
  'running',
  'succeeded',
  'incomplete',
  'failed',
  'interrupted',
]);
const issue = z.enum([
  'invalid_url',
  'http_error',
  'forbidden',
  'rate_limited',
  'timeout',
  'upstream_error',
  'body_limit',
  'request_limit',
  'malformed',
  'partial',
  'empty',
  'invalid_date',
  'internal',
]);
const warning = z.enum(['unknown_taxonomy', 'unknown_effect', 'invalid_date']);
const sourceSchedule = z.enum(['on_time', 'late', 'missed']);
const dispatchOutcome = z.enum(['succeeded', 'failed']);

export async function loadAdminDiagnostics<T>(read: () => Promise<T>) {
  try {
    return { state: 'available', data: await read() } as const;
  } catch (error) {
    logger.error(
      { event: 'admin.diagnostics_failed', ...safeFailure(error) },
      'Admin diagnostics read failed',
    );
    return { state: 'failed' } as const;
  }
}

export async function readAdminDiagnostics(
  db: ReturnType<typeof getDb>,
  now: Date,
) {
  const [health, delivery, [manual], dateRows] = await Promise.all([
    readSourceHealth(db, now),
    readDispatchHealth(db),
    db
      .select({
        overdue: sql<number>`count(*)::int`,
        oldestAt: min(sourceFetchRequests.queuedAt),
      })
      .from(sourceFetchRequests)
      .where(
        and(
          inArray(sourceFetchRequests.state, ['pending', 'claimed']),
          lt(
            sourceFetchRequests.queuedAt,
            new Date(now.getTime() - 10 * 60_000),
          ),
        ),
      ),
    db
      .select({
        source: sourceItems.sourceId,
        taxonomy: sql<number>`count(*) filter (where ${sourceItems.taxonomyId} is null)::int`,
        missing: sql<number>`count(*) filter (where ${sourceItems.evidence}->'effect'->>'reason' = 'missing')::int`,
        ambiguous: sql<number>`count(*) filter (where ${sourceItems.evidence}->'effect'->>'reason' = 'ambiguous')::int`,
        disagreement: sql<number>`count(*) filter (where ${sourceItems.evidence}->'effect'->>'reason' = 'disagreement')::int`,
      })
      .from(sourceItems)
      .where(inArray(sourceItems.sourceId, ['uqn', 'istitlaa']))
      .groupBy(sourceItems.sourceId),
  ]);
  const quarter = 15 * 60_000;
  const settledDispatchSlot = new Date(
    Math.floor((now.getTime() - 5 * 60_000) / quarter) * quarter,
  );
  return {
    sources: health.map(
      ({
        source,
        lastRun,
        lastSuccessAt,
        stale,
        schedule,
        scheduledSlot,
        blockedUntil,
      }) => {
        const dates = dateRows.find((row) => row.source === source);
        return {
          source,
          lastSuccessAt,
          stale,
          schedule: sourceSchedule.safeParse(schedule).data ?? 'missed',
          scheduledSlot,
          blockedUntil,
          lastAttemptAt: lastRun?.startedAt ?? null,
          outcome: outcome.safeParse(lastRun?.outcome).data ?? null,
          issue: issue.safeParse(lastRun?.issue).data ?? null,
          warnings: warning.options.filter(
            (code) =>
              Array.isArray(lastRun?.warnings) &&
              lastRun.warnings.includes(code),
          ),
          dates: {
            missing: dates?.missing ?? 0,
            ambiguous: dates?.ambiguous ?? 0,
            disagreement: dates?.disagreement ?? 0,
          },
          taxonomy: dates?.taxonomy ?? 0,
        };
      },
    ),
    manual: manual ?? { overdue: 0, oldestAt: null },
    dispatch: {
      lastCompletedAt: delivery.lastCompleted?.completedAt ?? null,
      lastSuccessAt: delivery.lastSuccessAt,
      outcome:
        dispatchOutcome.safeParse(delivery.lastCompleted?.outcome).data ?? null,
      missed:
        !delivery.lastCompleted?.completedAt ||
        delivery.lastCompleted.completedAt < settledDispatchSlot,
      failed: delivery.failed,
      expired: delivery.expired,
      unknown: delivery.unknown,
    },
  };
}
