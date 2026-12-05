import { GearIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { calendarCopy } from '@/modules/calendar/copy';
import {
  groupTimeline,
  orderTimeline,
  type TimelineEntry,
} from '@/modules/calendar/presentation';
import { readReminderPresentation } from '@/modules/calendar/reminder-read';
import {
  hasFilteredEvents,
  readCalendarOwner,
  readFilteredEvents,
  readNextCalendarDeadline,
} from '@/modules/calendar/repository';
import {
  CalendarEmpty,
  CalendarList,
} from '@/modules/calendar/ui/calendar-list';
import {
  CalendarStatus,
  calendarHealthy,
} from '@/modules/calendar/ui/calendar-status';
import { CalendarMonth } from '@/modules/calendar/ui/calendar-month';
import {
  EventCard,
  toCalendarCard,
  type CalendarCard,
} from '@/modules/calendar/ui/event-card';
import { WelcomeCards } from '@/modules/calendar/ui/welcome-cards';
import { calendarDates } from '@/modules/calendar/dates';
import { calendarMonthHref, readCalendarView } from '@/modules/calendar/view';
import { ForegroundBanner } from '@/modules/reminders/ui/foreground-banner';
import { OnboardingShell } from '@/modules/preferences/ui/onboarding-shell';
import { addDays, riyadhDay } from '@/modules/sources/dates';
import { readSourceHealth } from '@/modules/sources/runner';
import { ThemeToggle } from '@/modules/theme/controls';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const metadata = { title: calendarCopy.calendar.title };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession(await headers());
  if (!session) redirect('/sign-in');
  const db = getDb(readShellEnv(process.env).databaseUrl);
  const owner = await readCalendarOwner(db, session.user.id);
  if (!owner) redirect('/build');
  const now = new Date();
  const today = riyadhDay(now);
  const upcoming = { from: today };
  const recent = { from: addDays(today, -30), until: today };
  const params = await searchParams;
  const view = readCalendarView(params, today);
  const month = view.mode === 'month';
  const tab = view.mode === 'list' ? view.tab : 'upcoming';
  const window =
    view.mode === 'month' ? view.window : tab === 'recent' ? recent : upcoming;
  const [events, firstOther, secondOther, health, reminders, nextDeadline] =
    await Promise.all([
      readFilteredEvents(db, owner, window),
      hasFilteredEvents(
        db,
        owner,
        tab === 'recent' || month ? upcoming : recent,
      ),
      month ? hasFilteredEvents(db, owner, recent) : false,
      readSourceHealth(db, now),
      readReminderPresentation(db, {
        owner,
        now,
        window: tab === 'recent' ? upcoming : window,
      }),
      month ? readNextCalendarDeadline(db, owner, today) : null,
    ]);
  const entries: TimelineEntry[] = [
    ...events.map((event) => ({ kind: 'event' as const, event })),
    ...(tab === 'recent'
      ? []
      : reminders.cards.map((card) => ({ kind: 'reminder' as const, card }))),
  ];
  const empty = month
    ? entries.length === 0 && !firstOther && !secondOther
    : entries.length === 0 && !firstOther && reminders.cards.length === 0;
  const copy = calendarCopy.calendar;
  let contents = (
    <CalendarList
      entries={orderTimeline(entries, tab)}
      today={today}
      tab={tab}
    />
  );
  if (view.mode === 'month' && !empty) {
    const days: Record<
      string,
      { labels: ReturnType<typeof calendarDates>; cards: CalendarCard[] }
    > = {};
    for (
      let day = view.window.from;
      day < view.window.until;
      day = addDays(day, 1)
    ) {
      days[day] = { labels: calendarDates(day, today), cards: [] };
    }
    for (const group of groupTimeline(orderTimeline(entries, 'day'))) {
      for (const { day, entries } of group.days) {
        if (days[day]) days[day].cards = entries.map(toCalendarCard);
      }
    }
    contents = (
      <>
        {nextDeadline && (
          <section
            className="calendar-next-deadline"
            aria-labelledby="next-deadline-title"
          >
            <div>
              <h2 id="next-deadline-title">الموعد القادم</h2>
              <time dateTime={nextDeadline.day}>
                {calendarDates(nextDeadline.day, today).gregorian}
              </time>
            </div>
            <EventCard
              card={toCalendarCard({ kind: 'event', event: nextDeadline })}
            />
          </section>
        )}
        <CalendarMonth
          today={today}
          month={view.month}
          days={days}
          initialDay={view.selectedDay}
          focusOnMount={params.day === view.selectedDay}
        />
      </>
    );
  }
  return (
    <OnboardingShell
      title={copy.title}
      layout="calendar"
      headerAction={
        <>
          <ThemeToggle />
          <Link
            href="/settings"
            prefetch={false}
            className="header-action header-action-icon"
            aria-label={copy.settingsAria}
          >
            <GearIcon size={20} aria-hidden="true" focusable="false" />
          </Link>
        </>
      }
    >
      <WelcomeCards
        feedAvailable={Boolean(process.env.CALENDAR_FEED_SECRET?.trim())}
      />
      <div className="calendar" id="calendar-content" tabIndex={-1}>
        {owner.channel === 'push' && (
          <ForegroundBanner after={now.toISOString()} push />
        )}
        <CalendarStatus sources={health} />
        {empty ? (
          <CalendarEmpty healthy={calendarHealthy(health)} />
        ) : (
          <>
            <nav className="calendar-mode" aria-label={copy.viewAria}>
              <Link
                href="/calendar"
                aria-current={!month ? 'page' : undefined}
                prefetch={false}
              >
                {copy.view.list}
              </Link>
              <Link
                href={calendarMonthHref()}
                aria-current={month ? 'page' : undefined}
                prefetch={false}
              >
                {copy.view.month}
              </Link>
            </nav>
            {contents}
          </>
        )}
      </div>
    </OnboardingShell>
  );
}
