import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { calendarFeeds, users } from '../../server/db/schema';
import {
  readCalendarOwner,
  readFilteredEvents,
  type CalendarEvent,
} from '../calendar/repository';
import { readPreferences } from '../preferences/repository';
import type { Transaction } from '../reminders/gate';

export async function writeFeedId(
  tx: Transaction,
  userId: string,
  action: 'open' | 'rotate',
  now: Date,
): Promise<string | null> {
  const [owner] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  if (!owner || !(await readPreferences(tx, userId))) return null;
  if (action === 'open') {
    const [active] = await tx
      .select({ id: calendarFeeds.feedId })
      .from(calendarFeeds)
      .where(eq(calendarFeeds.userId, userId));
    if (active) return active.id;
  }
  const feedId = randomUUID();
  await tx
    .insert(calendarFeeds)
    .values({ userId, feedId, issuedAt: now })
    .onConflictDoUpdate({
      target: calendarFeeds.userId,
      set: { feedId, issuedAt: now },
    });
  return feedId;
}

export async function readFeedEvents(
  tx: Transaction,
  feedId: string,
): Promise<CalendarEvent[] | null> {
  const [feed] = await tx
    .select({ userId: calendarFeeds.userId })
    .from(calendarFeeds)
    .where(eq(calendarFeeds.feedId, feedId));
  if (!feed) return null;
  const owner = await readCalendarOwner(tx, feed.userId);
  return owner ? readFilteredEvents(tx, owner) : null;
}
