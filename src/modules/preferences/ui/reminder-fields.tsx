'use client';

import { closeLeadTimes, effectLeadTimes, type Choices } from '../choices';
import { leadTimeLabel, onboardingCopy as copy } from '../onboarding-copy';
import { ChoiceChip } from './choice-chip';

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
          <ChoiceChip
            key={value}
            selected={selected.includes(value)}
            onClick={() => {
              onChange(
                selected.includes(value)
                  ? selected.filter((day) => day !== value)
                  : [...selected, value],
              );
            }}
          >
            {leadTimeLabel(value, id === 'close')}
          </ChoiceChip>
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
