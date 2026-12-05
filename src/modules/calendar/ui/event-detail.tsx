import { ArrowUpLeftIcon } from '@phosphor-icons/react/dist/ssr';
import { OnboardingShell } from '../../preferences/ui/onboarding-shell';
import { calendarCopy } from '../copy';
import type { EventDetailView } from '../event-detail';
import { EventBadge } from './event-card';

export function EventDetail({ detail }: { detail: EventDetailView }) {
  return (
    <OnboardingShell
      title={calendarCopy.detail.title}
      back="/calendar"
      actions={
        <a
          className="onboarding-button onboarding-icon-action"
          href={detail.official.href}
        >
          {detail.official.label}
          <ArrowUpLeftIcon size={18} aria-hidden="true" focusable="false" />
        </a>
      }
    >
      <article className="calendar-detail">
        <div>
          <EventBadge type={detail.type} />
        </div>
        <h2>{detail.title}</h2>
        <div className="calendar-detail-dates">
          <time dateTime={detail.day}>{detail.allDay}</time>
          <p className="calendar-hijri">
            {detail.hijri} · {detail.relative}
          </p>
        </div>
        <dl className="calendar-detail-rows">
          {detail.rows.map(({ label, values, direction }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {values.map((value, index) => (
                  <bdi key={index} dir={direction}>
                    {value}
                  </bdi>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <p className="onboarding-small">{detail.disclaimer}</p>
      </article>
    </OnboardingShell>
  );
}
