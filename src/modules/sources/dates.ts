import type { Day } from './types';

const dayMillis = 86_400_000;
const timeZone = 'Asia/Riyadh';
const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const gregorian = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
  timeZone,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

export function normalizeDigits(raw: string) {
  return raw.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
}

function iso(year: number, month: number, day: number): Day | null {
  if (![year, month, day].every(Number.isInteger)) return null;
  if (
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return date.toISOString().slice(0, 10);
}

export function parseGregorian(
  raw: string,
  format: 'rss' | 'detail' | 'widget' | 'dmy' | 'iso',
): Day | null {
  const value = normalizeDigits(raw).trim();
  if (format === 'rss') {
    const parts =
      /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d \+0300$/.exec(
        value,
      );
    return parts
      ? iso(
          Number(parts[3]),
          months.indexOf(parts[2] ?? '') + 1,
          Number(parts[1]),
        )
      : null;
  }
  if (format === 'dmy' || format === 'widget') {
    const parts = (
      format === 'dmy'
        ? /^(\d{2})\/(\d{2})\/(\d{4})$/
        : /^(\d{2})-(\d{2})-(\d{4}) (?:[01]\d|2[0-3]):[0-5]\d$/
    ).exec(value);
    return parts
      ? iso(Number(parts[3]), Number(parts[2]), Number(parts[1]))
      : null;
  }
  const parts = (
    format === 'detail'
      ? /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?\+03:00| (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/
      : /^(\d{4})-(\d{2})-(\d{2})$/
  ).exec(value);
  return parts
    ? iso(Number(parts[1]), Number(parts[2]), Number(parts[3]))
    : null;
}

function parts(formatter: Intl.DateTimeFormat, instant: Date) {
  const fields = formatter.formatToParts(instant);
  const get = (name: string) =>
    Number(fields.find((part) => part.type === name)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function riyadhDay(now: Date): Day {
  const { year, month, day } = parts(gregorian, now);
  const value = iso(year, month, day);
  if (!value) throw new RangeError('Invalid Riyadh calendar day');
  return value;
}

export function addDays(day: Day, offset: number): Day {
  if (!Number.isSafeInteger(offset))
    throw new RangeError('Invalid day interval');
  const date = new Date(Date.parse(day) + offset * dayMillis);
  const result = iso(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  );
  if (!result) throw new RangeError('Invalid resulting calendar day');
  return result;
}

export function toUmmAlQura(day: Day) {
  checkUmmAlQura(hijri);
  return parts(hijri, calendarNoon(day));
}

export function fromUmmAlQura(raw: string): Day | null {
  const value = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(normalizeDigits(raw).trim());
  if (!value) return null;
  const [, day, month, year] = value.map(Number);
  if (
    !year ||
    year < 1400 ||
    year > 1499 ||
    !month ||
    month > 12 ||
    !day ||
    day > 30
  )
    return null;
  const target = year * 10000 + month * 100 + day;
  let low = Date.UTC(1979, 0, 1) / dayMillis;
  let high = Date.UTC(2078, 11, 31) / dayMillis;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = new Date(mid * dayMillis).toISOString().slice(0, 10);
    const fields = toUmmAlQura(candidate);
    const key = fields.year * 10000 + fields.month * 100 + fields.day;
    if (key === target) return candidate;
    if (key < target) low = mid + 1;
    else high = mid - 1;
  }
  return null;
}

export function calendarNoon(day: Day) {
  return new Date(Date.parse(day) + dayMillis / 2);
}

export function daysBetween(from: Day, until: Day) {
  return (Date.parse(until) - Date.parse(from)) / dayMillis;
}

export function checkUmmAlQura(formatter: Intl.DateTimeFormat) {
  if (formatter.resolvedOptions().calendar !== 'islamic-umalqura') {
    throw new Error('Umm Al-Qura calendar is unavailable');
  }
}
