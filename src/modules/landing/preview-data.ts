import { calendarCopy } from '../calendar/copy';
import { calendarDates } from '../calendar/dates';
import { addDays, calendarNoon } from '../sources/dates';
import type { Day } from '../sources/types';
import { landingCopy } from './copy';

const monthStart = '2027-02-01';
const monthEnd = '2027-03-01';
const { titles, label } = landingCopy.preview;
const { sources } = calendarCopy.detail;

const sampleEvents = [
  {
    id: 'effective',
    type: 'effective',
    day: '2027-02-09',
    title: titles.effective,
    source: sources.uq,
  },
  {
    id: 'closing-reminder',
    type: 'reminder',
    day: '2027-02-17',
    title: titles.reminder,
    source: sources.is,
  },
  {
    id: 'consultation-close',
    type: 'consultation_close',
    day: '2027-02-20',
    title: titles.closing,
    source: sources.is,
  },
] as const;

interface PreviewDay {
  day: Day;
  gregorianDay: number;
  hijriDay: number;
  gregorian: string;
  hijri: string;
  eventCount: number;
}

type PreviewEvent = (typeof sampleEvents)[number] & {
  label: typeof label;
  gregorian: string;
  hijri: string;
};

interface LandingPreview {
  monthLabel: string;
  weeks: readonly (readonly (PreviewDay | null)[])[];
  events: readonly PreviewEvent[];
}

export function getLandingPreview(): LandingPreview {
  const cells: (PreviewDay | null)[] = Array.from(
    { length: calendarNoon(monthStart).getUTCDay() },
    () => null,
  );
  for (let day: Day = monthStart; day < monthEnd; day = addDays(day, 1)) {
    const { fullGregorian, hijri, hijriDay } = calendarDates(day, monthStart);
    cells.push({
      day,
      gregorianDay: calendarNoon(day).getUTCDate(),
      hijriDay,
      gregorian: fullGregorian,
      hijri,
      eventCount: sampleEvents.filter((event) => event.day === day).length,
    });
  }
  while (cells.length % 7) cells.push(null);

  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }

  return {
    monthLabel: calendarDates(monthStart, monthStart).month,
    weeks,
    events: sampleEvents.map((event) => {
      const { fullGregorian, hijri } = calendarDates(event.day, monthStart);
      return { ...event, label, gregorian: fullGregorian, hijri };
    }),
  };
}
