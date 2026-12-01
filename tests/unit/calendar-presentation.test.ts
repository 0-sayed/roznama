import { expect, test, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { readFileSync } from 'node:fs';
import { calendarDates } from '../../src/modules/calendar/dates';
import { calendarCopy } from '../../src/modules/calendar/copy';
import {
  eventHref,
  calendarEventId,
} from '../../src/modules/calendar/event-link';
import {
  orderTimeline,
  groupTimeline,
  type TimelineEntry,
} from '../../src/modules/calendar/presentation';
import { readReminderPresentation } from '../../src/modules/calendar/reminder-read';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { addDays, riyadhDay } from '../../src/modules/sources/dates';
import * as schema from '../../src/server/db/schema';

test('uses Riyadh at the UTC boundary and formats relative dates', () => {
  const today = riyadhDay(new Date('2026-12-01T21:00:00Z'));
  expect(today).toBe('2026-12-02');
  expect(calendarDates('2024-03-11', today).hijriDay).toBe(1);
  const cases = [
    [0, 'اليوم'],
    [1, 'بكرة'],
    [-1, 'أمس'],
    [10, 'بعد 10 أيام'],
    [11, 'بعد 11 يوم'],
    [-10, 'قبل 10 أيام'],
    [-11, 'قبل 11 يوم'],
  ] as const;
  for (const [offset, label] of cases)
    expect(calendarDates(addDays(today, offset), today).relative).toBe(label);
});

test('retains approved calendar copy', () => {
  const copy = JSON.parse(
    readFileSync('planning/context/design/copy-deck.json', 'utf8'),
  );
  expect(calendarCopy.calendar.noRecent).toBe(copy.calendar.noRecent);
  expect(calendarCopy.calendar.month.noEvents).toBe(
    copy.calendar.month.noEvents,
  );
  expect(calendarCopy.empty).toEqual(copy.empty);
  expect(calendarCopy.eventBadges).toEqual(copy.shared.eventBadges);
  expect(calendarCopy.detail.disclaimer).toBe(copy.detail.disclaimer);
});

test('orders one timeline in all views', () => {
  const day = '2026-12-31';
  const event = (
    id: string,
    type:
      'consultation_open' | 'publication' | 'effective' | 'consultation_close',
    date = day,
  ): TimelineEntry => ({
    kind: 'event',
    event: {
      id,
      type,
      day: date,
      source: 'uqn',
      entity: null,
      taxonomyId: null,
      title: id,
      officialUrl: 'https://official.invalid/',
      schedulable: false,
      scheduleVersion: 1,
      closingChange: null,
      evidence: {
        source: 'uqn',
        publication: date,
        publicationRaw: {
          rss: null,
          gregorian: null,
          hijri: null,
          published: null,
          modified: null,
          widget: null,
          widgetHijri: null,
        },
        detailParserVersion: 1,
        detailValidators: {},
        multipleClauses: false,
        effect: {
          state: 'unknown',
          date: null,
          clause: null,
          portalDateRaw: null,
          reason: 'missing',
        },
      },
    },
  });
  const entries: TimelineEntry[] = [
    event('open', 'consultation_open'),
    event('pub-b', 'publication'),
    event('effect', 'effective'),
    event('close', 'consultation_close'),
    event('pub-a', 'publication'),
    {
      kind: 'reminder',
      card: {
        id: 'rem',
        eventId: 'close',
        eventType: 'consultation_close',
        day,
        leadDays: 1,
        title: 'Example',
      },
    },
  ];
  const ids = (list: TimelineEntry[]) =>
    list.map((row) => (row.kind === 'event' ? row.event.id : row.card.id));
  expect(ids(orderTimeline(entries, 'upcoming'))).toEqual([
    'rem',
    'close',
    'effect',
    'pub-a',
    'pub-b',
    'open',
  ]);
  expect(ids(orderTimeline(entries, 'day'))).toEqual(
    ids(orderTimeline(entries, 'upcoming')),
  );
  expect(ids(orderTimeline(entries, 'recent'))).toEqual([
    'open',
    'pub-b',
    'pub-a',
    'effect',
    'close',
  ]);
  expect(
    groupTimeline(
      orderTimeline(
        [...entries, event('next', 'publication', '2027-01-01')],
        'upcoming',
      ),
    ).map((group) => group.month),
  ).toEqual(['2026-12', '2027-01']);
});

test('keeps the reminder reader empty before T004', async () => {
  const db = drizzle.mock({ schema });
  const select = vi.spyOn(db, 'select');
  expect(
    await readReminderPresentation(db, {
      now: new Date(),
      owner: { userId: 'owner', channel: 'email', choices: defaultChoices() },
    }),
  ).toEqual({ cards: [], leads: [] });
  expect(select).not.toHaveBeenCalled();
});

test('builds and validates an encoded stable link', () => {
  const id = '00000000-0000-4000-8000-000000000001:consultation_close';
  expect(eventHref(id)).toBe(
    '/calendar/events/00000000-0000-4000-8000-000000000001%3Aconsultation_close',
  );
  expect(calendarEventId(id)).toBe(id);
  expect(calendarEventId(id.replace(':', '%3A'))).toBe(id);
  expect(calendarEventId(id + '/extra')).toBeNull();
  expect(
    calendarEventId(id.replace('consultation_close', 'invalid')),
  ).toBeNull();
});
