'use client';

import Link from 'next/link';
import { calendarCopy } from '../../calendar/copy';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { consultationSectors, gazetteCategories } from '../../sources/taxonomy';
import { choicesSchema, type Choices, type SourceGroup } from '../choices';
import { leadTimeLabel, onboardingCopy as copy } from '../onboarding-copy';
import { clearDraftState } from './draft-state';
import { OnboardingShell } from './onboarding-shell';

const title = 'اختيارات روزنامتك';

function labelsFor<Id>(
  group: SourceGroup<Id>,
  list: readonly { id: Id; label: string }[],
) {
  const selected: readonly Id[] = group.ids;
  return group.mode === 'all'
    ? [copy.builder.all]
    : list.filter(({ id }) => selected.includes(id)).map(({ label }) => label);
}

function Readback({ choices }: { choices: Choices }) {
  const entries = [
    [
      copy.builder.gazette.heading,
      labelsFor(choices.gazette, gazetteCategories),
    ],
    [
      copy.builder.consultations.heading,
      labelsFor(choices.consultation, consultationSectors),
    ],
    [
      copy.builder.events.heading,
      choices.events.map((event) => copy.builder.events.choices[event]),
    ],
    [
      copy.reminders.effectHeading,
      choices.effect.map((day) => leadTimeLabel(day, false)),
    ],
    [
      copy.reminders.closingHeading,
      choices.close.map((day) => leadTimeLabel(day, true)),
    ],
  ] as const;
  return (
    <section aria-label={title}>
      <dl className="onboarding-summary">
        {entries.map(([label, values]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{values.join('، ') || 'بدون اختيار'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function CompleteOnboarding({ google }: { google: boolean }) {
  const [result, setResult] = useState<
    { choices: Choices; savedDraft: boolean } | 'error' | null
  >(null);

  useEffect(() => {
    let mounted = true;
    async function finalize() {
      try {
        const response = await fetch('/api/onboarding/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (!response.ok) throw new Error('Setup completion failed');
        const data = z
          .object({ choices: choicesSchema, savedDraft: z.boolean() })
          .parse(await response.json());
        if (mounted) {
          setResult({
            choices: data.choices,
            savedDraft: data.savedDraft,
          });
          clearDraftState();
        }
      } catch {
        if (mounted) setResult('error');
      }
    }
    void finalize();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <OnboardingShell title={copy.signin.title}>
      {result === 'error' ? (
        <div>
          <p role="alert" className="onboarding-error">
            تعذّر حفظ اختياراتك. ارجع لاختياراتك وجرّب مرة ثانية.
          </p>
          <Link className="onboarding-link" href="/build" prefetch={false}>
            {copy.builder.title}
          </Link>
        </div>
      ) : result ? (
        <>
          <h2 className="onboarding-summary-title">{title}</h2>
          {result.savedDraft && (
            <p className="onboarding-note" role="status">
              {google ? copy.googleToast : copy.otpToast}
            </p>
          )}
          <Readback choices={result.choices} />
          <Link className="onboarding-button" href="/calendar" prefetch={false}>
            {calendarCopy.openCalendar}
          </Link>
        </>
      ) : (
        <p role="status" className="onboarding-small">
          جارٍ تحميل اختياراتك…
        </p>
      )}
    </OnboardingShell>
  );
}
