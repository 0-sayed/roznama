'use client';

import { closeLeadTimes, effectLeadTimes, type Choices } from '../choices';
import { onboardingCopy as copy } from '../onboarding-copy';

export function leadTimeLabel(value: number, closing: boolean) {
  if (value === 1)
    return closing ? copy.leadTimes.oneDayClosing : copy.leadTimes.oneDay;
  const format =
    value <= 10 ? copy.leadTimes.withinTen : copy.leadTimes.afterTen;
  return format.replace('{days}', String(value));
}

function LeadTimes<Days extends number>({
  id,
  title,
  values,
  selected,
  onChange,
}: {
  id: 'effect' | 'close';
  title: string;
  values: readonly Days[];
  selected: Days[];
  onChange: (values: Days[]) => void;
}) {
  return (
    <section className="onboarding-section" aria-labelledby={id + '-lead-time'}>
      <div className="onboarding-section-header">
        <h2 id={id + '-lead-time'}>{title}</h2>
      </div>
      <div className="onboarding-chips">
        {values.map((value) => (
          <button
            type="button"
            className="onboarding-chip"
            key={value}
            aria-pressed={selected.includes(value)}
            onClick={() => {
              onChange(
                selected.includes(value)
                  ? selected.filter((day) => day !== value)
                  : [...selected, value],
              );
            }}
          >
            {leadTimeLabel(value, id === 'close')}
          </button>
        ))}
      </div>
    </section>
  );
}

export function ReminderFields({
  choices,
  onChange,
}: {
  choices: Choices;
  onChange: (choices: Choices) => void;
}) {
  return (
    <>
      <LeadTimes
        id="effect"
        title={copy.reminders.effectHeading}
        values={effectLeadTimes}
        selected={choices.effect}
        onChange={(next) => {
          onChange({ ...choices, effect: next });
        }}
      />
      <LeadTimes
        id="close"
        title={copy.reminders.closingHeading}
        values={closeLeadTimes}
        selected={choices.close}
        onChange={(next) => {
          onChange({ ...choices, close: next });
        }}
      />
    </>
  );
}
