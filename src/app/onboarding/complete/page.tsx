import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireSession } from '@/modules/auth/guards';
import { CompleteOnboarding } from '@/modules/preferences/ui/complete-onboarding';

export default async function CompletePage({
  searchParams,
}: {
  searchParams: Promise<{ via?: string }>;
}) {
  if (!(await requireSession(await headers()))) redirect('/sign-in');
  return <CompleteOnboarding google={(await searchParams).via === 'google'} />;
}
