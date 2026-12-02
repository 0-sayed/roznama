import { expect, it } from 'vitest';
import type { CalendarEvent } from '../../src/modules/calendar/repository';
import { renderCalendar } from '../../src/modules/feeds/ical';

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'fixture:close',
    type: 'consultation_close',
    day: '2026-12-02',
    scheduleVersion: 1,
    schedulable: true,
    source: 'istitlaa',
    title: 'استطلاع',
    officialUrl: 'https://example.test/item',
    taxonomyId: '1',
    entity: null,
    evidence: {
      source: 'istitlaa',
      opening: '2026-12-01',
      closing: '2026-12-02',
      state: 'active',
      allowComment: true,
      portalStatus: 'Valid',
      hasResults: false,
      datesRaw: { startAr: '', endAr: '', startEn: null, endEn: null },
    },
    closingChange: null,
    lastObservedAt: new Date('2026-12-01T05:01:02Z'),
    ...overrides,
  };
}
const uid = (ics: string) => /^UID:(.+)\r$/m.exec(ics)?.[1];

it('serializes_stable_all_day_events', () => {
  const first = renderCalendar([event()]);
  const revised = renderCalendar([
    event({ day: '2026-12-31', scheduleVersion: 2 }),
  ]);
  expect(first).toContain('DTSTART;VALUE=DATE:20261202\r\n');
  expect(first).toContain('DTEND;VALUE=DATE:20261203\r\n');
  expect(first).toContain('DTSTAMP:20261201T050102Z\r\n');
  expect(revised).toContain('SEQUENCE:2\r\n');
  expect(revised).toContain('DTSTART;VALUE=DATE:20261231\r\n');
  expect(revised).toContain('DTEND;VALUE=DATE:20270101\r\n');
  expect(uid(first)).toBeTruthy();
  expect(uid(revised)).toBe(uid(first));
  expect(uid(renderCalendar([event({ id: 'fixture:other' })]))).not.toBe(
    uid(first),
  );
  expect(renderCalendar([])).not.toContain('BEGIN:VEVENT');
  expect(renderCalendar([])).toContain('BEGIN:VTIMEZONE\r\n');
});

it('folds_and_escapes_arabic_text', () => {
  const longTitle = 'استطلاع طويل '.repeat(17);
  const ics = renderCalendar([
    event({ title: longTitle + '؛,;\\\nATTENDEE:injected' }),
  ]);
  for (const line of ics.split('\r\n'))
    expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  const unfolded = ics.replaceAll('\r\n ', '');
  expect(unfolded).toContain(longTitle + '؛\\,\\;\\\\\\nATTENDEE:injected');
  expect(ics).not.toMatch(/(^|[\r\n])ATTENDEE:/);
  expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n\uFFFD]/);
  expect(ics).toContain('URL:https://example.test/item\r\n');
  expect(
    renderCalendar([event({ officialUrl: 'javascript:alert(1)' })]),
  ).not.toContain('URL:');
});

it('omits forbidden TEXT controls while preserving folded Arabic and escapes', () => {
  const controls = String.fromCharCode(0, 8, 11, 12, 14, 31, 127);
  const arabic = 'استطلاع طويل '.repeat(17);
  const ics = renderCalendar([
    event({ title: arabic + controls + 'عنوان\t,;\\\r\nتتمة' }),
  ]);
  for (const line of ics.split('\r\n')) {
    expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  }
  expect(ics.replaceAll('\r\n ', '')).toContain(
    arabic + 'عنوان\t\\,\\;\\\\\\nتتمة',
  );
  for (const control of controls) expect(ics.includes(control)).toBe(false);
});
