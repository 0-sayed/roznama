import { and, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { pushSubscriptions } from '../../server/db/schema';
import type { Transaction } from './gate';
import type { PushSubscriptionInput } from './push-endpoint';

export type Installation = typeof pushSubscriptions.$inferSelect;

export class PushInstallationLimit extends Error {}

const maxActiveInstallations = 8;

export async function registerPush(
  tx: Transaction,
  userId: string,
  input: PushSubscriptionInput,
  now: Date,
): Promise<Installation> {
  if (input.expiresAt && input.expiresAt <= now)
    throw new Error('Expired push subscription');
  const otherInstallations = await tx
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        eq(pushSubscriptions.active, true),
        ne(pushSubscriptions.endpoint, input.endpoint),
        or(
          isNull(pushSubscriptions.expiresAt),
          gt(pushSubscriptions.expiresAt, now),
        ),
      ),
    )
    .limit(maxActiveInstallations);
  if (otherInstallations.length >= maxActiveInstallations)
    throw new PushInstallationLimit();
  const [row] = await tx
    .insert(pushSubscriptions)
    .values({ ...input, userId, seenAt: now })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        ...input,
        userId,
        seenAt: now,
        active: true,
        generation: sql`case when ${pushSubscriptions.active} and ${pushSubscriptions.userId} = ${userId}
          and ${pushSubscriptions.p256dh} = ${input.p256dh} and ${pushSubscriptions.auth} = ${input.auth}
          then ${pushSubscriptions.generation} else ${pushSubscriptions.generation} + 1 end`,
      },
    })
    .returning();
  if (!row) throw new Error('Push registration unavailable');
  return row;
}

export async function retirePush(
  tx: Transaction,
  id: string,
  generation: number,
) {
  await tx
    .update(pushSubscriptions)
    .set({ active: false })
    .where(
      and(
        eq(pushSubscriptions.id, id),
        eq(pushSubscriptions.generation, generation),
      ),
    );
}

export async function retireOwnedPush(
  tx: Transaction,
  userId: string,
  id: string,
) {
  await tx
    .update(pushSubscriptions)
    .set({ active: false })
    .where(
      and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.id, id)),
    );
}
