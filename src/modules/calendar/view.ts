import { parseDate } from '@internationalized/date';
import { parseGregorian } from '../sources/dates';
import type { Day } from '../sources/types';

type Query = Record<string, string | string[] | undefined>;

export function monthInRange(month: string) {
  return (
    month >= '1000-01' &&
    month <= '9999-11' &&
    /^\d{4}-\d{2}$/u.test(month) &&
    parseGregorian(month + '-01', 'iso') !== null
  );
}

export function calendarMonthHref(month?: string, day?: Day) {
  const search = new URLSearchParams({ view: 'month' });
  if (month) search.set('month', month);
  if (day) search.set('day', day);
  return '/calendar?' + search.toString();
}

export function readCalendarView(input: Query, today: Day) {
  if (input.view !== 'month') {
    return {
      mode: 'list' as const,
      tab: input.tab === 'recent' ? ('recent' as const) : ('upcoming' as const),
    };
  }
  const currentMonth = today.slice(0, 7);
  const month =
    typeof input.month === 'string' && monthInRange(input.month)
      ? input.month
      : currentMonth;
  const from = month + '-01';
  const until = parseDate(from).add({ months: 1 }).toString();
  const requested =
    typeof input.day === 'string' && input.day.startsWith(month + '-')
      ? parseGregorian(input.day, 'iso')
      : null;
  return {
    mode: 'month' as const,
    month,
    selectedDay: requested ?? (month === currentMonth ? today : from),
    window: { from, until },
  };
}
