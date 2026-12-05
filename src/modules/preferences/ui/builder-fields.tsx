'use client';

import { CaretDownIcon, CaretUpIcon, CheckIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { consultationSectors, gazetteCategories } from '../../sources/taxonomy';
import {
  eventTypes,
  toggleAll,
  toggleChoice,
  type Choices,
  type SourceGroup,
} from '../choices';
import { onboardingCopy as copy } from '../onboarding-copy';
import { ChoiceChip } from './choice-chip';
import { HelpSheet, type HelpId } from './help-sheet';

interface ChoiceOption<Id> {
  id: Id;
  label: string;
  helpId?: HelpId;
}

function SourceFields<Id extends string | number>({
  id,
  title,
  subtitle,
  helpLabel,
  options,
  value,
  onChange,
}: {
  id: 'uq' | 'is';
  title: string;
  subtitle: string;
  helpLabel: string;
  options: readonly ChoiceOption<Id>[];
  value: SourceGroup<Id>;
  onChange: (next: SourceGroup<Id>) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const ids: readonly Id[] = value.ids;
  return (
    <section className="onboarding-section" aria-labelledby={id + '-label'}>
      <div className="onboarding-section-header">
        <div>
          <h2 id={id + '-label'}>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <HelpSheet id={id} label={helpLabel} compact />
      </div>
      <div className="onboarding-list" id={id + '-options'}>
        <button
          type="button"
          className="onboarding-option onboarding-option-all"
          aria-pressed={value.mode === 'all'}
          onClick={() => {
            onChange(toggleAll(value));
          }}
        >
          <span className="onboarding-mark-choice" aria-hidden="true">
            <CheckIcon size={14} focusable="false" />
          </span>
          {copy.builder.all}
        </button>
        {options
          .slice(0, expanded ? options.length : 5)
          .map(({ id: option, label, helpId }) => (
            <div className="onboarding-option-row" key={option}>
              <button
                type="button"
                className="onboarding-option"
                aria-pressed={ids.includes(option)}
                onClick={() => {
                  onChange(toggleChoice(value, option));
                }}
              >
                <span className="onboarding-mark-choice" aria-hidden="true">
                  <CheckIcon size={14} focusable="false" />
                </span>
                {label}
              </button>
              {helpId && (
                <HelpSheet
                  id={helpId}
                  label={copy.builder.categoryHelpAria.replace(
                    '{category}',
                    label,
                  )}
                  compact
                />
              )}
            </div>
          ))}
        <button
          type="button"
          className="onboarding-more onboarding-icon-action"
          aria-expanded={expanded}
          aria-controls={id + '-options'}
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded
            ? copy.builder.collapse
            : 'عرض الكل (' + String(options.length) + ')'}
          {expanded ? (
            <CaretUpIcon size={16} aria-hidden="true" focusable="false" />
          ) : (
            <CaretDownIcon size={16} aria-hidden="true" focusable="false" />
          )}
        </button>
      </div>
    </section>
  );
}

const gazetteOptions = gazetteCategories.map((category) => ({
  ...category,
  helpId: category.label,
}));

export function BuilderRequirement({ invalid }: { invalid: boolean }) {
  return invalid ? (
    <p className="onboarding-small" role="alert">
      {copy.builder.required}
    </p>
  ) : null;
}

export function BuilderFields({
  choices,
  onChange,
}: {
  choices: Choices;
  onChange: (choices: Choices) => void;
}) {
  const gazette = copy.builder.gazette;
  const sectors = copy.builder.consultations;
  const events = copy.builder.events;
  return (
    <div className="builder-fields">
      <SourceFields
        id="uq"
        title={gazette.heading}
        subtitle={gazette.subtitle}
        helpLabel={gazette.helpAria}
        options={gazetteOptions}
        value={choices.gazette}
        onChange={(next) => {
          onChange({ ...choices, gazette: next });
        }}
      />
      <SourceFields
        id="is"
        title={sectors.heading}
        subtitle={sectors.subtitle}
        helpLabel={sectors.helpAria}
        options={consultationSectors}
        value={choices.consultation}
        onChange={(next) => {
          onChange({ ...choices, consultation: next });
        }}
      />
      <section className="onboarding-section" aria-labelledby="events-label">
        <div className="onboarding-section-header">
          <div>
            <h2 id="events-label">{events.heading}</h2>
            <p>{events.subtitle}</p>
          </div>
        </div>
        <div className="onboarding-chips">
          {eventTypes.map((event) => (
            <ChoiceChip
              key={event}
              selected={choices.events.includes(event)}
              onClick={() => {
                onChange({
                  ...choices,
                  events: choices.events.includes(event)
                    ? choices.events.filter((entry) => entry !== event)
                    : [...choices.events, event],
                });
              }}
            >
              {events.choices[event]}
            </ChoiceChip>
          ))}
        </div>
        <div className="onboarding-chips">
          {eventTypes.map((event) => (
            <HelpSheet
              key={event}
              id={event}
              label={events.helpLink.replace(
                '{eventLabel}',
                events.choices[event],
              )}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
