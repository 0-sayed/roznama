import { consultationSectors, gazetteCategories } from '../sources/taxonomy';
import type { Day, EventType } from '../sources/types';
import type { CalendarEvent } from './repository';
import type { ReminderCard } from './reminder-read';

export type TimelineEntry =
  | { kind: 'event'; event: CalendarEvent }
  | { kind: 'reminder'; card: ReminderCard };
interface MonthGroup {
  month: string;
  days: { day: Day; entries: TimelineEntry[] }[];
}

const priority: Record<EventType, number> = {
  consultation_close: 1,
  effective: 2,
  publication: 3,
  consultation_open: 4,
};

function entryData(entry: TimelineEntry) {
  if (entry.kind === 'reminder')
    return { day: entry.card.day, id: entry.card.id, rank: 0 };
  return {
    day: entry.event.day,
    id: entry.event.id,
    rank: priority[entry.event.type],
  };
}

function lexical(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function orderTimeline(
  entries: readonly TimelineEntry[],
  view: 'upcoming' | 'recent' | 'day',
) {
  const ordered = entries
    .filter((entry) => view !== 'recent' || entry.kind === 'event')
    .sort((first, second) => {
      const a = entryData(first);
      const b = entryData(second);
      return lexical(a.day, b.day) || a.rank - b.rank || lexical(a.id, b.id);
    });
  return view === 'recent' ? ordered.reverse() : ordered;
}

export function groupTimeline(entries: readonly TimelineEntry[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const entry of entries) {
    const { day } = entryData(entry);
    const month = day.slice(0, 7);
    let group = groups.at(-1);
    if (group?.month !== month) {
      group = { month, days: [] };
      groups.push(group);
    }
    const last = group.days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else group.days.push({ day, entries: [entry] });
  }
  return groups;
}

export function classification(event: CalendarEvent) {
  const categories =
    event.source === 'uqn' ? gazetteCategories : consultationSectors;
  return (
    categories.find(({ id }) => String(id) === event.taxonomyId)?.label ??
    'غير مصنّف'
  );
}
