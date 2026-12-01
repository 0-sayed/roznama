import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { readFilteredEvents } from '../calendar/repository';
import { readPreferences } from '../preferences/repository';
import { riyadhDay } from '../sources/dates';
import {
  deliveryAttempts,
  preferences,
  reminderDeliveries,
} from '../../server/db/schema';
import type { Transaction } from './gate';
import { leadSchedule } from './schedule';

export async function reconcileOwner(
  tx: Transaction,
  userId: string,
  now: Date,
  itemIds?: string[],
) {
  const owner = await readPreferences(tx, userId);
  const candidates =
    owner && owner.channel !== 'off'
      ? await readFilteredEvents(
          tx,
          { userId, ...owner },
          { from: riyadhDay(now) },
          itemIds,
        )
      : [];
  const slots = owner
    ? candidates.flatMap((event) => leadSchedule(event, owner.choices))
    : [];
  const channel = owner?.channel;
  const current = await tx
    .select()
    .from(reminderDeliveries)
    .where(
      and(
        eq(reminderDeliveries.userId, userId),
        inArray(reminderDeliveries.state, ['pending', 'claimed']),
        itemIds &&
          inArray(
            sql<string>`split_part(${reminderDeliveries.eventId}, ':', 1)`,
            itemIds,
          ),
      ),
    );
  const identity = (eventId: string, version: number, leadDays: number) =>
    `${eventId}:${version.toString()}:${leadDays.toString()}`;
  const permitted = new Set(
    slots.map((slot) =>
      identity(slot.eventId, slot.scheduleVersion, slot.leadDays),
    ),
  );
  const stale = current.filter(
    (row) =>
      row.channel !== channel ||
      !permitted.has(identity(row.eventId, row.scheduleVersion, row.leadDays)),
  );
  if (stale.length) {
    await tx
      .update(reminderDeliveries)
      .set({ state: 'superseded', claimToken: null, claimExpiresAt: null })
      .where(
        inArray(
          reminderDeliveries.id,
          stale.map(({ id }) => id),
        ),
      );
  }
  if (!channel || channel === 'off') return;

  const future = slots.filter(({ dueAt }) => dueAt >= now);
  if (!future.length) return;
  await tx
    .insert(reminderDeliveries)
    .values(
      future.map(({ day, dueAt, ...slot }) => ({
        eventId: slot.eventId,
        scheduleVersion: slot.scheduleVersion,
        leadDays: slot.leadDays,
        userId,
        channel,
        targetDay: day,
        dueAt,
        expiresAt: slot.expiresAt,
        nextAttemptAt: dueAt,
      })),
    )
    .onConflictDoUpdate({
      target: [
        reminderDeliveries.eventId,
        reminderDeliveries.scheduleVersion,
        reminderDeliveries.leadDays,
        reminderDeliveries.userId,
        reminderDeliveries.channel,
      ],
      set: { state: 'pending', nextAttemptAt: sql`excluded.next_attempt_at` },
      setWhere: sql`${reminderDeliveries.state} = 'superseded' and not exists (
      select 1 from ${deliveryAttempts} where ${deliveryAttempts.reminderId} = ${reminderDeliveries.id}
    )`,
    });
}

export async function reconcileItems(
  tx: Transaction,
  itemIds: string[],
  now: Date,
) {
  if (!itemIds.length) return;
  const enabled = await tx
    .select({ userId: preferences.userId })
    .from(preferences)
    .where(ne(preferences.channel, 'off'));
  for (const { userId } of enabled)
    await reconcileOwner(tx, userId, now, itemIds);
}

export async function reconcileExistingOwners(tx: Transaction, now: Date) {
  const enabled = await tx
    .select({ userId: preferences.userId })
    .from(preferences)
    .where(ne(preferences.channel, 'off'));
  for (const { userId } of enabled) await reconcileOwner(tx, userId, now);
}
