import Link from 'next/link';
import { leadTimeLabel } from '../../preferences/onboarding-copy';
import { classification, type TimelineEntry } from '../presentation';
import { calendarCopy, eventLabel } from '../copy';
import { eventHref } from '../event-link';

export function toCalendarCard(entry: TimelineEntry) {
  if (entry.kind === 'reminder') {
    const { id, day, eventType, eventId, leadDays, title } = entry.card;
    const closing = eventType === 'consultation_close';
    const template = closing
      ? calendarCopy.calendar.card.closingReminder
      : calendarCopy.calendar.card.effectReminder;
    return {
      id,
      day,
      type: 'reminder' as const,
      href: eventHref(eventId),
      title: template
        .replace('{leadTime}', leadTimeLabel(leadDays, closing))
        .replace('{title}', () => title),
      meta: null,
      changed: false,
    };
  }
  const event = entry.event;
  const template =
    event.source === 'uqn'
      ? calendarCopy.calendar.card.gazetteMeta
      : calendarCopy.calendar.card.consultationMeta;
  return {
    id: event.id,
    type: event.type,
    title: event.title,
    day: event.day,
    href: eventHref(event.id),
    meta: template.replace('{category}', classification(event)),
    changed: event.closingChange !== null,
  };
}

export type CalendarCard = ReturnType<typeof toCalendarCard>;

export function EventBadge({ type }: { type: CalendarCard['type'] }) {
  return (
    <span className="calendar-badge" data-badge={type}>
      {eventLabel(type)}
    </span>
  );
}

export function EventCardContent({
  card,
}: {
  card: Pick<CalendarCard, 'type' | 'title' | 'changed' | 'meta'>;
}) {
  return (
    <>
      <EventBadge type={card.type} />
      <span className="calendar-card-title">{card.title}</span>
      {card.changed && <span className="calendar-change">تغيّر الموعد</span>}
      {card.meta && <span className="calendar-meta">{card.meta}</span>}
    </>
  );
}

export function EventCard({ card }: { card: CalendarCard }) {
  return (
    <Link
      className="calendar-card"
      href={card.href}
      prefetch={false}
      data-event-type={card.type}
    >
      <EventCardContent card={card} />
    </Link>
  );
}
