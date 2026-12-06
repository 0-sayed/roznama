import { GearIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { calendarCopy } from '@/modules/calendar/copy';
import { CalendarChips } from '@/modules/calendar/ui/calendar-chips';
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
import {
  calendarListHref,
  calendarMonthHref,
  readCalendarView,
} from '@/modules/calendar/view';
import { ForegroundBanner } from '@/modules/reminders/ui/foreground-banner';
import { OnboardingShell } from '@/modules/preferences/ui/onboarding-shell';
import { addDays, riyadhDay } from '@/modules/sources/dates';
import type { SourceId } from '@/modules/sources/types';
import { readSourceHealth } from '@/modules/sources/runner';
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
  const params = await searchParams;
  const view = readCalendarView(params, today);
  const { source } = view;
  const upcoming = { from: today, source };
  const recent = { from: addDays(today, -30), until: today, source };
  const month = view.mode === 'month';
  const tab = view.mode === 'list' ? view.tab : 'upcoming';
  const window =
    view.mode === 'month'
      ? { ...view.window, source }
      : tab === 'recent'
        ? recent
        : upcoming;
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
      month ? readNextCalendarDeadline(db, owner, today, source) : null,
    ]);
  const entries: TimelineEntry[] = [
    ...events.map((event) => ({ kind: 'event' as const, event })),
    ...(tab === 'recent'
      ? []
      : reminders.cards.map((card) => ({ kind: 'reminder' as const, card }))),
  ];
  const empty =
    !source &&
    entries.length === 0 &&
    !firstOther &&
    (month ? !secondOther : reminders.cards.length === 0);
  const copy = calendarCopy.calendar;
  function sourceHref(next?: SourceId) {
    if (view.mode === 'list') return calendarListHref(view.tab, next);
    return calendarMonthHref(
      params.month === view.month ? view.month : undefined,
      params.day === view.selectedDay ? view.selectedDay : undefined,
      next,
    );
  }
  let contents = (
    <CalendarList
      entries={orderTimeline(entries, tab)}
      today={today}
      tab={tab}
      source={source}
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
          source={source}
        />
      </>
    );
  }
  return (
    <OnboardingShell
      title={copy.title}
      hideTitle
      layout="calendar"
      headerAction={
        <>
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
        <nav className="calendar-mode" aria-label={copy.viewAria}>
          <Link
            href={calendarListHref('upcoming', source)}
            aria-current={!month ? 'page' : undefined}
            prefetch={false}
          >
            {copy.view.list}
          </Link>
          <Link
            href={calendarMonthHref(undefined, undefined, source)}
            aria-current={month ? 'page' : undefined}
            prefetch={false}
          >
            {copy.view.month}
          </Link>
        </nav>
        <div className="calendar-filters">
          {!month && (
            <CalendarChips
              label={copy.tabsAria}
              items={[
                {
                  label: copy.tabs.up,
                  href: calendarListHref('upcoming', source),
                  selected: tab === 'upcoming',
                },
                {
                  label: copy.tabs.past,
                  href: calendarListHref('recent', source),
                  selected: tab === 'recent',
                },
              ]}
            />
          )}
          <CalendarChips
            label={copy.sourceAria}
            items={([undefined, 'uqn', 'istitlaa'] as const).map((next) => ({
              label: copy.sources[next ?? 'all'],
              href: sourceHref(next),
              selected: next === source,
            }))}
          />
        </div>
        {empty ? <CalendarEmpty healthy={calendarHealthy(health)} /> : contents}
      </div>
    </OnboardingShell>
  );
}
