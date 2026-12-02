import { leadTimeLabel } from '../preferences/onboarding-copy';
import type { Day } from '../sources/types';
import { calendarCopy, eventLabel } from './copy';
import { calendarDates } from './dates';
import { classification } from './presentation';
import type { ReminderLead } from './reminder-read';
import type { CalendarEvent } from './repository';

export function eventDetail(
  event: CalendarEvent,
  today: Day,
  leads: readonly ReminderLead[],
) {
  const copy = calendarCopy.detail;
  const { evidence, day, type, source, entity, closingChange } = event;
  const dates = calendarDates(day, today);
  const relatedDay = (value: Day) => calendarDates(value, today).gregorian;
  const fullDay = (value: Day) => calendarDates(value, today).fullGregorian;
  const sourceName = copy.sources[source === 'uqn' ? 'uq' : 'is'];
  const rows: { label: string; values: string[]; direction?: 'ltr' }[] = [
    { label: copy.labels.type, values: [eventLabel(type)] },
    { label: copy.labels.source, values: [sourceName] },
    {
      label: source === 'uqn' ? copy.labels.category : copy.labels.sector,
      values: [classification(event)],
    },
  ];

  if (entity) rows.push({ label: copy.labels.entity, values: [entity] });
  let action: string = copy.official.uq;

  if (evidence.source === 'uqn') {
    const effect = evidence.effect;
    if (type === 'publication') {
      let effective: string = copy.effectiveUnknown;
      if (effect.state === 'verified' && effect.date) {
        const label = fullDay(effect.date);
        effective =
          effect.date === evidence.publication
            ? copy.effectiveOnPublication.replace('{date}', label)
            : label;
      }
      rows.push({ label: copy.labels.effect, values: [effective] });
    }
    const { clause } = effect;
    if (clause && (type === 'effective' || effect.state === 'unknown')) {
      rows.push({
        label: copy.labels.basis,
        values: [copy.basisQuote.replace('{clause}', () => clause)],
      });
    }
    if (
      effect.state === 'unknown' &&
      effect.reason === 'disagreement' &&
      effect.portalDateRaw
    ) {
      rows.push({
        label: 'تاريخ البوابة',
        values: [effect.portalDateRaw],
        direction: 'ltr',
      });
    }
  } else {
    rows.push({
      label: copy.labels.consultationPeriod,
      values: [
        copy.periodFrom.replace('{date}', fullDay(evidence.opening)),
        copy.periodTo.replace('{date}', fullDay(evidence.closing)),
      ],
    });
    if (closingChange) {
      rows.push({
        label: 'تغيّر الموعد',
        values: [
          copy.periodFrom.replace('{date}', fullDay(closingChange.oldDay)),
          copy.periodTo.replace('{date}', fullDay(closingChange.newDay)),
        ],
      });
    }
    action =
      evidence.state === 'active' && evidence.allowComment
        ? copy.official.participate
        : copy.official.openProject;
  }

  if (leads.length && (type === 'effective' || type === 'consultation_close')) {
    rows.push({
      label: copy.labels.reminders,
      values: leads.map(({ day, leadDays }) =>
        copy.reminderLine
          .replace(
            '{leadTime}',
            leadTimeLabel(leadDays, type === 'consultation_close'),
          )
          .replace('{date}', relatedDay(day)),
      ),
    });
  }

  return {
    title: event.title,
    type,
    day,
    hijri: dates.hijri,
    relative: dates.relative,
    allDay: copy.allDay.replace('{date}', dates.fullGregorian),
    rows,
    disclaimer: copy.disclaimer,
    official: { href: event.officialUrl, label: action },
  };
}

export type EventDetailView = ReturnType<typeof eventDetail>;
