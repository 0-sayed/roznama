'use client';
import { useRouter } from 'next/navigation';
import { canContinueBuilder } from '@/modules/preferences/choices';
import { onboardingCopy as copy } from '@/modules/preferences/onboarding-copy';
import { OnboardingShell } from '@/modules/preferences/ui/onboarding-shell';
import { useState } from 'react';
import {
  useDraftState,
  writeDraftState,
} from '@/modules/preferences/ui/draft-state';
import { ReminderFields } from '@/modules/preferences/ui/reminder-fields';
import { InstallCard } from '@/modules/pwa/ui/install-provider';

export default function RemindersOnboarding() {
  const router = useRouter();
  const choices = useDraftState();
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  async function proceed() {
    setStatus('saving');
    try {
      const response = await fetch('/api/onboarding/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choices }),
      });
      if (!response.ok) throw new Error('Draft staging failed');
      router.push('/sign-in?intent=setup');
    } catch {
      setStatus('error');
    }
  }

  return (
    <OnboardingShell
      title={copy.reminders.title}
      back="/build"
      actions={
        <>
          {status === 'error' && (
            <p role="alert" className="onboarding-error">
              تعذّر حفظ اختياراتك. جرّب مرة ثانية.
            </p>
          )}
          <button
            type="button"
            className="onboarding-button"
            disabled={status === 'saving' || !canContinueBuilder(choices)}
            onClick={() => {
              void proceed();
            }}
          >
            {copy.reminders.next}
          </button>
        </>
      }
    >
      <p className="onboarding-lead">{copy.reminders.lead}</p>
      <ReminderFields choices={choices} onChange={writeDraftState} />
      <p className="onboarding-note">{copy.reminders.note}</p>
      <InstallCard />
    </OnboardingShell>
  );
}
