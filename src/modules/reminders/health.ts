import { desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { getDb } from '../../server/db/client';
import { dispatchRuns } from '../../server/db/schema';

type Db = ReturnType<typeof getDb>;
export async function readDispatchHealth(db: Db) {
  const fields = {
    startedAt: dispatchRuns.startedAt,
    completedAt: dispatchRuns.completedAt,
    outcome: dispatchRuns.outcome,
    counts: dispatchRuns.counts,
  };
  const [[completed], [successful], totals] = await Promise.all([
    db
      .select(fields)
      .from(dispatchRuns)
      .where(isNotNull(dispatchRuns.completedAt))
      .orderBy(desc(dispatchRuns.completedAt))
      .limit(1),
    db
      .select({ completedAt: dispatchRuns.completedAt })
      .from(dispatchRuns)
      .where(eq(dispatchRuns.outcome, 'succeeded'))
      .orderBy(desc(dispatchRuns.completedAt))
      .limit(1),
    db.execute<{ expired: number; failed: number }>(sql`select
      count(*) filter (where state = 'expired')::int as expired,
      count(*) filter (where state in ('failed', 'unknown'))::int as failed
      from (select state from reminder_deliveries union all select state from change_deliveries) as work`),
  ]);
  return {
    lastCompleted: completed ?? null,
    lastSuccessAt: successful?.completedAt ?? null,
    expired: totals.rows[0]?.expired ?? 0,
    failed: totals.rows[0]?.failed ?? 0,
  };
}
