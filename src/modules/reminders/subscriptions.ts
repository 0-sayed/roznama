import { and, eq, sql } from 'drizzle-orm';
import { pushSubscriptions } from '../../server/db/schema';
import type { Transaction } from './gate';
import type { PushSubscriptionInput } from './push-endpoint';

export type Installation = typeof pushSubscriptions.$inferSelect;

export async function registerPush(
  tx: Transaction,
  userId: string,
  input: PushSubscriptionInput,
  now: Date,
): Promise<Installation> {
  if (input.expiresAt && input.expiresAt <= now)
    throw new Error('Expired push subscription');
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
