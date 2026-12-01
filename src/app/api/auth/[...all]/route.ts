import { getOnboardingHttp } from '@/modules/auth/onboarding-http';

export const runtime = 'nodejs';

export function GET(request: Request) {
  return getOnboardingHttp().authCallback(request);
}

export const POST = GET;
