import { afterEach, expect, it, vi } from 'vitest';
import {
  addDays,
  fromUmmAlQura,
  parseGregorian,
  riyadhDay,
  toUmmAlQura,
} from '../../../src/modules/sources/dates';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('parses only valid date formats while preserving offset-local days', () => {
  expect(parseGregorian('Fri, 27 Nov 2026 23:45:00 +0300', 'rss')).toBe(
    '2026-11-27',
  );
  expect(parseGregorian('2026-11-27T00:01:00+03:00', 'detail')).toBe(
    '2026-11-27',
  );
  expect(parseGregorian('2026-11-27 15:00:00', 'detail')).toBe('2026-11-27');
  expect(parseGregorian('2026-11-27 25:00:00', 'detail')).toBeNull();
  expect(parseGregorian('26-05-2027 15:00', 'widget')).toBe('2027-05-26');
  expect(parseGregorian('26-05-2027 25:00', 'widget')).toBeNull();
  expect(parseGregorian('٢٩/٠٢/٢٠٢٤', 'dmy')).toBe('2024-02-29');
  expect(parseGregorian('29/02/2026', 'dmy')).toBeNull();
  expect(addDays('2026-11-27', 180)).toBe('2027-05-26');
});

it.each([
  ['٢٩/٠٥/١٤٤٨', '2026-11-09'],
  ['30/07/1448', '2027-01-08'],
  ['29/06/1448', '2026-12-09'],
  ['30/06/1448', null],
  ['01/07/1448', '2026-12-10'],
  ['01/01/1399', null],
])('round-trips Umm Al-Qura date %s', (raw, day) => {
  expect(fromUmmAlQura(raw)).toBe(day);
  if (day === '2026-12-09') {
    expect(toUmmAlQura(day)).toEqual({
      year: 1448,
      month: 6,
      day: 29,
    });
  }
});

it('uses the new Riyadh day at midnight in another process time zone', () => {
  vi.stubEnv('TZ', 'UTC');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T20:59:59Z'));
  expect(riyadhDay(new Date())).toBe('2026-12-01');
  vi.setSystemTime(new Date('2026-12-01T21:00:00Z'));
  expect(riyadhDay(new Date())).toBe('2026-12-02');
});
