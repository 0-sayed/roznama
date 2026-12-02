import { createHash } from 'node:crypto';
import { eventLabel } from '../calendar/copy';
import type { CalendarEvent } from '../calendar/repository';
import { addDays } from '../sources/dates';

const crlf = '\r\n';

function icalText(value: string) {
  return (
    value
      // RFC 5545 keeps tabs and represents line breaks as escapes.
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replaceAll('\\', '\\\\')
      .replaceAll(',', '\\,')
      .replaceAll(';', '\\;')
      .replace(/\r\n|\r|\n/g, '\\n')
  );
}

function foldLine(line: string) {
  if (Buffer.byteLength(line) <= 75) return line;
  let folded = '';
  let bytes = 0;
  for (const character of line) {
    const width = Buffer.byteLength(character);
    if (bytes + width > 75) {
      folded += crlf + ' ';
      bytes = 1;
    }
    folded += character;
    bytes += width;
  }
  return folded;
}

function officialHttps(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function calendarEvent(event: CalendarEvent) {
  const id = createHash('sha256').update(event.id).digest('base64url');
  const stamp = event.lastObservedAt
    .toISOString()
    .replace(/[:-]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  const url = officialHttps(event.officialUrl);
  return [
    'BEGIN:VEVENT',
    'UID:' + id + '@roznama',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + event.day.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + addDays(event.day, 1).replaceAll('-', ''),
    'SEQUENCE:' + String(event.scheduleVersion),
    'SUMMARY:' + icalText(eventLabel(event.type) + ' · ' + event.title),
    ...(url ? ['URL:' + url] : []),
    'END:VEVENT',
  ];
}

const emptyCalendarComponent = [
  'BEGIN:VTIMEZONE',
  'TZID:Asia/Riyadh',
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0300',
  'TZOFFSETTO:+0300',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export function renderCalendar(events: readonly CalendarEvent[]): string {
  const sorted = events.toSorted(
    (left, right) =>
      left.day.localeCompare(right.day) || left.id.localeCompare(right.id),
  );
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Roznama//Saudi Regulations Calendar//AR',
    ...(sorted.length ? sorted.flatMap(calendarEvent) : emptyCalendarComponent),
    'END:VCALENDAR',
    '',
  ]
    .map(foldLine)
    .join(crlf);
}
