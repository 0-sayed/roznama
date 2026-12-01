'use client';
import { useRouter } from 'next/navigation';
import { canContinueBuilder } from '@/modules/preferences/choices';
import { onboardingCopy as copy } from '@/modules/preferences/onboarding-copy';
import { OnboardingShell } from '@/modules/preferences/ui/onboarding-shell';
import {
  useDraftState,
  writeDraftState,
} from '@/modules/preferences/ui/draft-state';
import { BuilderFields } from '@/modules/preferences/ui/builder-fields';

export default function BuildOnboarding() {
  const router = useRouter();
  const choices = useDraftState();
  const enabled = canContinueBuilder(choices);
  return (
    <OnboardingShell
      title={copy.builder.title}
      back="/"
      actions={
        <>
          {!enabled && (
            <p className="onboarding-small">{copy.builder.required}</p>
          )}
          <button
            type="button"
            className="onboarding-button"
            disabled={!enabled}
            onClick={() => {
              router.push('/reminders');
            }}
          >
            {copy.builder.next}
          </button>
        </>
      }
    >
      <p className="onboarding-lead">{copy.builder.lead}</p>
      <BuilderFields choices={choices} onChange={writeDraftState} />
    </OnboardingShell>
  );
}
