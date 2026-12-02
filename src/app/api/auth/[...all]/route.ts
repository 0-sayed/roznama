import { getOnboardingHttp } from '@/modules/auth/onboarding-http';

export const runtime = 'nodejs';

export function GET(request: Request) {
  return getOnboardingHttp().authCallback(request);
}

export function POST(request: Request) {
  if (new URL(request.url).pathname === '/api/auth/sign-out') {
    return getOnboardingHttp().authSignOut(request);
  }
  return GET(request);
}
