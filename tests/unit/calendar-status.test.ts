import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { CalendarStatus } from '../../src/modules/calendar/ui/calendar-status';
import {
  EventCard,
  toCalendarCard,
} from '../../src/modules/calendar/ui/event-card';
import { syncDate } from '../../src/modules/calendar/dates';
import type { ComponentProps } from 'react';

test('retains last successful timestamp through failures and marks a never-synced source', () => {
  const success = new Date('2026-12-01T06:00:00Z');
  const later = new Date('2026-12-02T06:00:00Z');
  const rows: ComponentProps<typeof CalendarStatus>['sources'] = [
    {
      source: 'uqn',
      lastSuccessAt: success,
      lastRun: { outcome: 'incomplete', startedAt: later, finishedAt: later },
      stale: true,
      schedule: 'missed',
    },
    {
      source: 'istitlaa',
      lastSuccessAt: null,
      lastRun: null,
      stale: true,
      schedule: 'missed',
    },
  ];
  const html = renderToStaticMarkup(
    createElement(CalendarStatus, { sources: rows }),
  );
  expect(html).toContain(syncDate(success));
  expect(html).not.toContain(syncDate(later));
  expect(html).toContain('تعذّر تحديث المصدر');
  expect(html).toContain('لم تتم المزامنة بعد');
});

test('reminder shows the approved one-day label and opens its parent', () => {
  const html = renderToStaticMarkup(
    createElement(EventCard, {
      card: toCalendarCard({
        kind: 'reminder',
        card: {
          id: 'reminder',
          eventId: 'parent:consultation_close',
          eventType: 'consultation_close',
          title: 'مشروع',
          day: '2026-12-03',
          leadDays: 1,
        },
      }),
    }),
  );
  expect(html).toContain('24 ساعة');
  expect(html).toContain('/calendar/events/parent%3Aconsultation_close');
});
