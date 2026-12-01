import type { CalendarEvent } from '../calendar/repository';
import type { Choices } from '../preferences/choices';
import { addDays } from '../sources/dates';
import type { Day } from '../sources/types';

export interface LeadSlot {
  eventId: string;
  scheduleVersion: number;
  eventType: 'effective' | 'consultation_close';
  day: Day;
  leadDays: number;
  dueAt: Date;
  expiresAt: Date;
}

type Schedulable = Pick<
  CalendarEvent,
  'id' | 'day' | 'type' | 'scheduleVersion' | 'schedulable'
>;

export function leadSchedule(event: Schedulable, choices: Choices): LeadSlot[] {
  const { type, schedulable, scheduleVersion, id } = event;
  if (!schedulable || (type !== 'effective' && type !== 'consultation_close'))
    return [];
  const choice = type === 'effective' ? 'effect' : 'close';
  if (!choices.events.includes(choice)) return [];
  return choices[choice].map((leadDays) => {
    const day = addDays(event.day, -leadDays);
    return {
      eventId: id,
      scheduleVersion,
      eventType: type,
      day,
      leadDays,
      dueAt: new Date(day + 'T09:00:00+03:00'),
      expiresAt: new Date(addDays(day, 1) + 'T00:00:00+03:00'),
    };
  });
}
