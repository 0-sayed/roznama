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
  return db.transaction(
    async (tx) => {
      const [completed] = await tx
        .select(fields)
        .from(dispatchRuns)
        .where(isNotNull(dispatchRuns.completedAt))
        .orderBy(desc(dispatchRuns.completedAt))
        .limit(1);
      const [successful] = await tx
        .select({ completedAt: dispatchRuns.completedAt })
        .from(dispatchRuns)
        .where(eq(dispatchRuns.outcome, 'succeeded'))
        .orderBy(desc(dispatchRuns.completedAt))
        .limit(1);
      const totals = await tx.execute<{
        expired: number;
        failed: number;
        unknown: number;
      }>(sql`select
      count(*) filter (where state = 'expired')::int as expired,
      count(*) filter (where state = 'failed')::int as failed,
      count(*) filter (where state = 'unknown')::int as unknown
      from (select state from reminder_deliveries union all select state from change_deliveries) as work`);
      return {
        lastCompleted: completed ?? null,
        lastSuccessAt: successful?.completedAt ?? null,
        expired: totals.rows[0]?.expired ?? 0,
        failed: totals.rows[0]?.failed ?? 0,
        unknown: totals.rows[0]?.unknown ?? 0,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
