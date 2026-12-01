import { cookies } from 'next/headers';
import { onboardingDraftCookieName } from '@/modules/auth/onboarding-http';
import { SignInForm } from '@/modules/auth/ui/sign-in-form';
import { optionalAuthProvider, readShellEnv } from '@/server/env/schema';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ intent?: string; status?: string }>;
}) {
  const params = await searchParams;
  const failed = params.status === 'error';
  const draftCookie = onboardingDraftCookieName(
    readShellEnv(process.env).appOrigin,
  );
  const pending = failed && (await cookies()).has(draftCookie);
  return (
    <SignInForm
      intent={params.intent === 'setup' || pending ? 'setup' : 'existing'}
      failed={failed}
      googleEnabled={!!optionalAuthProvider('google', process.env)}
      emailEnabled={!!optionalAuthProvider('email', process.env)}
    />
  );
}
