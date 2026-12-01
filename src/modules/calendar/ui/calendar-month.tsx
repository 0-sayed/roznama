'use client';

import { parseDate, type CalendarDate } from '@internationalized/date';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  I18nProvider,
} from 'react-aria-components';
import type { Day } from '../../sources/types';
import { calendarCopy } from '../copy';
import type { calendarDates } from '../dates';
import { calendarMonthHref, monthInRange } from '../view';
import { CalendarDay } from './calendar-list';
import { EventCard, type CalendarCard } from './event-card';

interface MonthProps {
  today: Day;
  month: string;
  initialDay: Day;
  focusOnMount: boolean;
  days: Partial<
    Record<
      Day,
      { labels: ReturnType<typeof calendarDates>; cards: CalendarCard[] }
    >
  >;
}

function MonthGrid({
  month,
  today,
  initialDay,
  focusOnMount,
  days,
}: MonthProps) {
  const [selected, setSelected] = useState(() => parseDate(initialDay));
  const [focused, setFocused] = useState(() => parseDate(initialDay));
  const router = useRouter();
  const copy = calendarCopy.calendar.month;
  function moveFocus(date: CalendarDate) {
    const day = date.toString();
    const targetMonth = day.slice(0, 7);
    if (targetMonth === month) setFocused(date);
    else if (monthInRange(targetMonth))
      router.push(calendarMonthHref(targetMonth, day), { scroll: false });
  }
  const agendaDay = selected.toString();
  const agenda = days[agendaDay];
  if (!agenda) throw new Error('Calendar month agenda is missing');
  return (
    <>
      <I18nProvider locale="ar-SA-u-ca-gregory-nu-latn">
        <Calendar
          aria-label={calendarCopy.calendar.view.month}
          value={selected}
          onChange={setSelected}
          focusedValue={focused}
          onFocusChange={moveFocus}
          autoFocus={focusOnMount}
          firstDayOfWeek="sun"
        >
          <CalendarGrid weekdayStyle="long" className="calendar-grid">
            <CalendarGridHeader>
              {(weekday) => (
                <CalendarHeaderCell>
                  {weekday.replace(/^ال/u, '')}
                </CalendarHeaderCell>
              )}
            </CalendarGridHeader>
            <CalendarGridBody>
              {(date) => {
                const day = date.toString();
                const info = days[day];
                const count = info?.cards.length ?? 0;
                const label =
                  info &&
                  (count > 0
                    ? copy.dayWithEventsAria
                        .replace('{date}', info.labels.fullGregorian)
                        .replace('{count}', String(count))
                    : info.labels.fullGregorian);
                return (
                  <CalendarCell
                    date={date}
                    className="calendar-cell"
                    render={(props) => (
                      <div
                        {...props}
                        aria-label={
                          day === today && label
                            ? label + '، ' + calendarCopy.relativeDays.today
                            : label
                        }
                        aria-current={day === today ? 'date' : undefined}
                        data-today={day === today || undefined}
                        data-cell-day={info ? day : undefined}
                        data-event-count={info ? count : undefined}
                      >
                        {info && (
                          <>
                            <span className="calendar-cell-gregorian">
                              {date.day}
                            </span>
                            <span
                              className="calendar-cell-hijri"
                              aria-hidden="true"
                            >
                              {info.labels.hijriDay}
                            </span>
                            <span
                              className="calendar-cell-dots"
                              aria-hidden="true"
                            >
                              {Array.from(
                                { length: Math.min(count, 3) },
                                (_, index) => (
                                  <span key={index} />
                                ),
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  />
                );
              }}
            </CalendarGridBody>
          </CalendarGrid>
        </Calendar>
      </I18nProvider>
      <CalendarDay day={agendaDay} labels={agenda.labels}>
        {agenda.cards.length ? (
          agenda.cards.map((card) => <EventCard key={card.id} card={card} />)
        ) : (
          <p className="onboarding-small">{copy.noEvents}</p>
        )}
      </CalendarDay>
    </>
  );
}

export function CalendarMonth(props: MonthProps) {
  const { month, days, initialDay } = props;
  const firstDay = parseDate(month + '-01');
  const first = days[firstDay.toString()];
  if (!first) throw new Error('Calendar month heading is missing');
  const previous = firstDay.subtract({ months: 1 }).toString().slice(0, 7);
  const next = firstDay.add({ months: 1 }).toString().slice(0, 7);
  const { prevAria, nextAria } = calendarCopy.calendar.month;
  return (
    <div className="calendar-month">
      <nav
        className="calendar-month-nav"
        aria-label={calendarCopy.calendar.view.month}
      >
        {monthInRange(previous) && (
          <Link
            href={calendarMonthHref(previous)}
            aria-label={prevAria}
            prefetch={false}
            scroll={false}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        )}
        <h2>{first.labels.month}</h2>
        {monthInRange(next) && (
          <Link
            href={calendarMonthHref(next)}
            aria-label={nextAria}
            prefetch={false}
            scroll={false}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </Link>
        )}
      </nav>
      <MonthGrid key={month + ':' + initialDay} {...props} />
    </div>
  );
}
