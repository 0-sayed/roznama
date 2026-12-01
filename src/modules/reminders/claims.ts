import { randomUUID } from 'node:crypto';
import { and, asc, eq, lte, or } from 'drizzle-orm';
import { changeDeliveries, reminderDeliveries } from '../../server/db/schema';
import type { Transaction } from './gate';

const deliveryTables = {
  reminder: reminderDeliveries,
  change: changeDeliveries,
};
type WorkKind = keyof typeof deliveryTables;
export interface Claim {
  kind: WorkKind;
  id: string;
  token: string;
  scheduleVersion?: number;
}
export type WorkRow =
  typeof reminderDeliveries.$inferSelect | typeof changeDeliveries.$inferSelect;

export async function claimDue(
  tx: Transaction,
  now: Date,
  limit: number,
): Promise<Claim[]> {
  const claims: Claim[] = [];
  for (let index = 0; index < limit; index++) {
    const candidates = [];
    for (const kind of ['reminder', 'change'] as const) {
      const table = deliveryTables[kind];
      const [row] = await tx
        .select()
        .from(table)
        .where(
          or(
            and(
              eq(table.state, 'pending'),
              or(lte(table.nextAttemptAt, now), lte(table.expiresAt, now)),
            ),
            and(eq(table.state, 'claimed'), lte(table.claimExpiresAt, now)),
          ),
        )
        .orderBy(asc(table.nextAttemptAt), asc(table.id))
        .limit(1)
        .for('update', { skipLocked: true });
      if (row) candidates.push({ kind, row });
    }
    candidates.sort(
      (a, b) =>
        a.row.nextAttemptAt.getTime() - b.row.nextAttemptAt.getTime() ||
        a.row.id.localeCompare(b.row.id),
    );
    const next = candidates[0];
    if (!next) break;
    const { kind, row } = next;
    const token = randomUUID();
    const table = deliveryTables[kind];
    await tx
      .update(table)
      .set({
        state: 'claimed',
        claimToken: token,
        claimExpiresAt: new Date(now.getTime() + 300_000),
      })
      .where(eq(table.id, row.id));
    claims.push({
      kind,
      id: row.id,
      token,
      scheduleVersion:
        'scheduleVersion' in row ? row.scheduleVersion : undefined,
    });
  }
  return claims;
}

export function claimMatch(claim: Claim) {
  const table = deliveryTables[claim.kind];
  return and(
    eq(table.id, claim.id),
    eq(table.state, 'claimed'),
    eq(table.claimToken, claim.token),
  );
}

export async function deferFailedPreparation(
  tx: Transaction,
  claim: Claim,
  now: Date,
) {
  const table = deliveryTables[claim.kind];
  const row = await readClaim(tx, claim);
  if (!row) return;
  const failures = row.preparationFailures + 1;
  await tx
    .update(table)
    .set({ preparationFailures: failures })
    .where(claimMatch(claim));
  await finishClaim(
    tx,
    claim,
    row.expiresAt <= now ? 'expired' : failures >= 3 ? 'failed' : 'pending',
    new Date(Math.min(row.expiresAt.getTime(), now.getTime() + 900_000)),
  );
}

export async function readClaim(
  tx: Transaction,
  claim: Claim,
): Promise<WorkRow | undefined> {
  const [row] = await tx
    .select()
    .from(deliveryTables[claim.kind])
    .where(claimMatch(claim));
  return row;
}

type TerminalState = Exclude<WorkRow['state'], 'claimed'>;

export async function finishClaim(
  tx: Transaction,
  claim: Claim,
  state: TerminalState,
  nextAttemptAt?: Date,
) {
  await tx
    .update(deliveryTables[claim.kind])
    .set({
      state,
      nextAttemptAt,
      claimToken: null,
      claimExpiresAt: null,
    })
    .where(claimMatch(claim));
}
