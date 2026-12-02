import { calendarCopy } from '@/modules/calendar/copy';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { eventDetail } from '@/modules/calendar/event-detail';
import { calendarEventId } from '@/modules/calendar/event-link';
import { readReminderPresentation } from '@/modules/calendar/reminder-read';
import {
  readCalendarOwner,
  readFilteredEvent,
} from '@/modules/calendar/repository';
import { EventDetail } from '@/modules/calendar/ui/event-detail';
import { riyadhDay } from '@/modules/sources/dates';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const metadata = { title: calendarCopy.detail.title };

export default async function EventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const session = await requireSession(await headers());
  if (!session) redirect('/sign-in');
  const eventId = calendarEventId((await params).eventId);
  if (!eventId) redirect('/calendar');
  const db = getDb(readShellEnv(process.env).databaseUrl);
  const owner = await readCalendarOwner(db, session.user.id);
  if (!owner) redirect('/calendar');
  const event = await readFilteredEvent(db, owner, eventId);
  if (!event) redirect('/calendar');
  const now = new Date();
  const { leads } = await readReminderPresentation(db, { owner, now, eventId });
  return <EventDetail detail={eventDetail(event, riyadhDay(now), leads)} />;
}
