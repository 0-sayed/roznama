import { CalendarBlankIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Day } from '../../sources/types';
import { calendarCopy } from '../copy';
import { calendarDates } from '../dates';
import { groupTimeline, type TimelineEntry } from '../presentation';
import { EventCard, toCalendarCard } from './event-card';

export function CalendarDay({
  day,
  labels,
  children,
}: {
  day: Day;
  labels: ReturnType<typeof calendarDates>;
  children: ReactNode;
}) {
  return (
    <section className="calendar-day" data-day={day}>
      <h3>
        <time dateTime={day}>{labels.gregorian}</time>
        <span className="calendar-hijri">{labels.hijri}</span>
        <span className="calendar-relative">{labels.relative}</span>
      </h3>
      {children}
    </section>
  );
}

export function CalendarList({
  entries,
  today,
  tab,
}: {
  entries: TimelineEntry[];
  today: Day;
  tab: 'upcoming' | 'recent';
}) {
  const copy = calendarCopy.calendar;
  return (
    <>
      <nav className="calendar-tabs" aria-label={copy.title}>
        <Link
          href="/calendar"
          aria-current={tab === 'upcoming' ? 'page' : undefined}
          prefetch={false}
        >
          {copy.tabs.up}
        </Link>
        <Link
          href="/calendar?tab=recent"
          aria-current={tab === 'recent' ? 'page' : undefined}
          prefetch={false}
        >
          {copy.tabs.past}
        </Link>
      </nav>
      {entries.length === 0 ? (
        <p className="calendar-empty-tab">
          {tab === 'recent' ? copy.noRecent : copy.noUpcoming}
        </p>
      ) : (
        groupTimeline(entries).map(({ month, days }) => (
          <section className="calendar-group" key={month}>
            <h2>{calendarDates(month + '-01', today).month}</h2>
            {days.map(({ day, entries }) => (
              <CalendarDay
                day={day}
                labels={calendarDates(day, today)}
                key={day}
              >
                {entries.map((entry) => {
                  const card = toCalendarCard(entry);
                  return <EventCard card={card} key={card.id} />;
                })}
              </CalendarDay>
            ))}
          </section>
        ))
      )}
    </>
  );
}

export function CalendarEmpty({ healthy }: { healthy: boolean }) {
  const { title, lead, staleLead, widen } = calendarCopy.empty;
  return (
    <section className="calendar-empty">
      <span className="calendar-empty-mark" aria-hidden="true">
        <CalendarBlankIcon size={30} focusable="false" />
      </span>
      <h2>{title}</h2>
      <p className="onboarding-lead">{healthy ? lead : staleLead}</p>
      <Link href="/build" className="onboarding-button" prefetch={false}>
        {widen}
      </Link>
    </section>
  );
}
