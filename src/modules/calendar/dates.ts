import {
  calendarNoon,
  checkUmmAlQura,
  daysBetween,
  toUmmAlQura,
} from '../sources/dates';
import type { Day } from '../sources/types';
import { calendarCopy } from './copy';

function gregorian(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {
    timeZone: 'Asia/Riyadh',
    ...options,
  });
}
const dateOptions = { weekday: 'long', day: 'numeric', month: 'long' } as const;
const brief = gregorian(dateOptions);
const full = gregorian({ ...dateOptions, year: 'numeric' });
const month = gregorian({ year: 'numeric', month: 'long' });
const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});
const sync = gregorian({ dateStyle: 'medium', timeStyle: 'short' });

function relativeLabel(offset: number) {
  const {
    today,
    tomorrow,
    yesterday,
    withinTen,
    afterTen,
    pastWithinTen,
    pastAfterTen,
  } = calendarCopy.relativeDays;
  if (offset === 0) return today;
  if (offset === 1) return tomorrow;
  if (offset === -1) return yesterday;
  const count = Math.abs(offset);
  const template =
    offset > 0
      ? count <= 10
        ? withinTen
        : afterTen
      : count <= 10
        ? pastWithinTen
        : pastAfterTen;
  return template.replace('{days}', String(count));
}

export function calendarDates(day: Day, today: Day) {
  checkUmmAlQura(hijri);
  const instant = calendarNoon(day);
  return {
    gregorian: brief.format(instant),
    fullGregorian: full.format(instant),
    hijri: hijri.format(instant),
    hijriDay: toUmmAlQura(day).day,
    relative: relativeLabel(daysBetween(today, day)),
    month: month.format(instant),
  };
}

export function syncDate(instant: Date) {
  return sync.format(instant);
}
