import { getOnboardingHttp } from '@/modules/auth/onboarding-http';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  const { action } = await params;
  return getOnboardingHttp().authAction(request, action);
}
