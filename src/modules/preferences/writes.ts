import { eq } from 'drizzle-orm';
import { preferences } from '../../server/db/schema';
import type { Channel } from '../reminders/contracts';
import { lockDeliveryWrites, type Transaction } from '../reminders/gate';
import { reconcileOwner } from '../reminders/planner';
import { ensurePreferences, saveChoices } from './repository';

export async function writeReminderChoices(
  tx: Transaction,
  userId: string,
  choices: unknown,
  now: Date,
) {
  await lockDeliveryWrites(tx);
  await saveChoices(tx, userId, choices);
  await reconcileOwner(tx, userId, now);
}

export async function writeReminderChannel(
  tx: Transaction,
  userId: string,
  channel: Channel,
  now: Date,
) {
  await lockDeliveryWrites(tx);
  await ensurePreferences(tx, userId);
  await tx
    .update(preferences)
    .set({ channel })
    .where(eq(preferences.userId, userId));
  await reconcileOwner(tx, userId, now);
}
