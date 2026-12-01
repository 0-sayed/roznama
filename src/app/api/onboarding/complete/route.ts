import { getOnboardingHttp } from '@/modules/auth/onboarding-http';

export const runtime = 'nodejs';

export function POST(request: Request) {
  return getOnboardingHttp().complete(request);
}
