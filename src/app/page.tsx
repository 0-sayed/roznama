import Link from 'next/link';
import { onboardingCopy as copy } from '@/modules/preferences/onboarding-copy';
import { HomeHint } from '@/modules/preferences/ui/home-hint';
import { OnboardingShell } from '@/modules/preferences/ui/onboarding-shell';

export default function HomePage() {
  return (
    <OnboardingShell
      title={copy.home.title}
      home
      actions={
        <>
          <Link className="onboarding-button" href="/build" prefetch={false}>
            {copy.home.start}
          </Link>
          <p className="onboarding-small">{copy.home.footer}</p>
          <Link className="onboarding-link" href="/sign-in" prefetch={false}>
            تسجيل الدخول
          </Link>
        </>
      }
    >
      <p className="onboarding-lead">{copy.home.lead}</p>
      <HomeHint />
    </OnboardingShell>
  );
}
