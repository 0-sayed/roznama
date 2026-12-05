import { afterEach, expect, it, vi } from 'vitest';
import SignInPage from '../../src/app/sign-in/page';

vi.mock('@/modules/preferences/onboarding-copy', () => ({
  onboardingCopy: { signin: { title: 'تسجيل الدخول' } },
}));
vi.mock('@/modules/auth/onboarding-http', () => ({
  onboardingDraftCookieName: () => 'fixture-draft',
}));
vi.mock('@/modules/auth/ui/sign-in-form', () => ({ SignInForm: vi.fn() }));
vi.mock('@/server/env/schema', () => import('../../src/server/env/schema'));

afterEach(() => vi.unstubAllEnvs());

it.each([
  [undefined, undefined, false],
  ['', '', false],
  ['123-fixture.apps.googleusercontent.com', undefined, false],
  [undefined, 'fixture-secret', false],
  ['123-fixture.apps.googleusercontent.com', 'fixture-secret', true],
] as const)(
  'renders Google only when both credentials are configured (%#)',
  async (id, secret, enabled) => {
    vi.stubEnv('GOOGLE_CLIENT_ID', id);
    vi.stubEnv('GOOGLE_CLIENT_SECRET', secret);
    vi.stubEnv('BETTER_AUTH_SECRET', 'a'.repeat(32));
    vi.stubEnv('APP_ORIGIN', 'http://127.0.0.1:3061');
    vi.stubEnv('BETTER_AUTH_URL', 'http://127.0.0.1:3061');
    vi.stubEnv('DATABASE_URL', 'postgresql://fixture@127.0.0.1/fixture');
    for (const intent of ['existing', 'setup'] as const) {
      const page = await SignInPage({
        searchParams: Promise.resolve({ intent }),
      });
      expect(page.props).toMatchObject({ intent, googleEnabled: enabled });
    }
  },
);
