import type { Day } from '../sources/types';
import { addDays, riyadhDay } from '../sources/dates';
import { leadSchedule } from '../reminders/schedule';
import { readFilteredEvent, readFilteredEvents } from './repository';
import type { CalendarDb, CalendarOwner, EventWindow } from './repository';

export interface ReminderCard {
  id: string;
  eventId: string;
  eventType: 'effective' | 'consultation_close';
  title: string;
  day: Day;
  leadDays: number;
}
export interface ReminderLead {
  day: Day;
  leadDays: number;
}

type ReminderRead = (
  db: Omit<CalendarDb, '$client'>,
  input: {
    owner: CalendarOwner;
    now: Date;
    window?: EventWindow;
    eventId?: string;
  },
) => Promise<{
  cards: readonly ReminderCard[];
  leads: readonly ReminderLead[];
}>;

export const readReminderPresentation: ReminderRead = async (
  db,
  { owner, now, window, eventId },
) => {
  if (eventId) {
    const event = await readFilteredEvent(db, owner, eventId);
    const leads = event
      ? leadSchedule(event, owner.choices)
          .filter(({ dueAt }) => dueAt >= now)
          .map(({ day, leadDays }) => ({ day, leadDays }))
      : [];
    return { cards: [], leads };
  }

  const today = riyadhDay(now);
  const from = window?.from && window.from > today ? window.from : today;
  const until = window?.until;
  const events = await readFilteredEvents(db, owner, {
    from,
    until: until ? addDays(until, 30) : undefined,
    source: window?.source,
  });
  const cards = events.flatMap((event) =>
    leadSchedule(event, owner.choices)
      .filter(
        ({ day, dueAt }) =>
          dueAt >= now && day >= from && (!until || day < until),
      )
      .map(({ eventId, eventType, day, leadDays }) => ({
        id: `${eventId}:lead:${leadDays.toString()}`,
        eventId,
        eventType,
        title: event.title,
        day,
        leadDays,
      })),
  );
  return { cards, leads: [] };
};
