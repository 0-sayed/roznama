import type { Day } from '../sources/types';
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

export const readReminderPresentation: ReminderRead = () => {
  // T004 supplies eligible rows for the current event schedule version.
  return Promise.resolve({ cards: [], leads: [] });
};
