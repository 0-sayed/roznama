import { expect, test } from 'vitest';
import { readCalendarView } from '../../src/modules/calendar/view';

const today = '2026-12-02';
test('defaults to Riyadh today in the current month and day one elsewhere', () => {
  expect(readCalendarView({ view: 'month' }, today)).toEqual({
    mode: 'month',
    month: '2026-12',
    selectedDay: today,
    window: { from: '2026-12-01', until: '2027-01-01' },
  });
  expect(
    readCalendarView({ view: 'month', month: '2027-01' }, today),
  ).toMatchObject({ selectedDay: '2027-01-01' });
});

test('rejects invalid or repeated date inputs and retains valid leap days', () => {
  expect(
    readCalendarView({ view: 'month', month: ['2026-09', '2026-10'] }, today),
  ).toMatchObject({ selectedDay: today });
  expect(
    readCalendarView({ view: 'month', month: '2026-13' }, today),
  ).toMatchObject({ selectedDay: today });
  expect(
    readCalendarView({ view: 'month', month: '9999-12' }, today),
  ).toMatchObject({ selectedDay: today });
  expect(
    readCalendarView(
      { view: 'month', month: '2026-02', day: '2026-02-29' },
      today,
    ),
  ).toMatchObject({ selectedDay: '2026-02-01' });
  expect(
    readCalendarView(
      { view: 'month', month: '2024-02', day: '2024-02-29' },
      today,
    ),
  ).toMatchObject({ selectedDay: '2024-02-29' });
  expect(readCalendarView({ tab: ['recent', 'recent'] }, today)).toEqual({
    mode: 'list',
    tab: 'upcoming',
  });
});
