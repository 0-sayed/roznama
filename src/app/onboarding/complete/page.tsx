import { setupCopy } from '@/modules/reminders/copy';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { onboardingDraftCookieName } from '@/modules/auth/onboarding-http';
import { readShellEnv } from '@/server/env/schema';
import { CompleteOnboarding } from '@/modules/preferences/ui/complete-onboarding';

export const metadata = { title: setupCopy.title };

export default async function CompletePage({
  searchParams,
}: {
  searchParams: Promise<{ via?: string }>;
}) {
  if (!(await requireSession(await headers()))) {
    const draftCookie = onboardingDraftCookieName(
      readShellEnv(process.env).appOrigin,
    );
    redirect(
      (await cookies()).has(draftCookie) ? '/sign-in?intent=setup' : '/sign-in',
    );
  }
  return <CompleteOnboarding google={(await searchParams).via === 'google'} />;
}
