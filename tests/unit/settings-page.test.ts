import { afterEach, expect, it, vi } from 'vitest';
import SettingsPage from '../../src/app/settings/page';

vi.mock('@/modules/preferences/settings-owner', async () => {
  const { defaultChoices } =
    await import('../../src/modules/preferences/choices');
  return {
    requireSettingsOwner: vi.fn().mockResolvedValue({
      email: 'fixture@example.test',
      preferences: { choices: defaultChoices(), channel: 'off' },
    }),
  };
});
vi.mock('@/modules/preferences/ui/settings-view', () => ({
  SettingsView: vi.fn(),
}));
vi.mock(
  '@/modules/reminders/push-env',
  () => import('../../src/modules/reminders/push-env'),
);
vi.mock('@/server/env/schema', () => import('../../src/server/env/schema'));
vi.mock('@/server/logging', () => import('../../src/server/logging'));

afterEach(() => vi.unstubAllEnvs());

it('renders account settings when the optional VAPID configuration is invalid', async () => {
  vi.stubEnv('VAPID_PUBLIC_KEY', 'malformed');
  vi.stubEnv('VAPID_PRIVATE_KEY', 'fixture');
  vi.stubEnv('VAPID_SUBJECT', 'mailto:fixture@example.test');
  const view = await SettingsPage({
    searchParams: Promise.resolve({ sheet: 'delete' }),
  });
  expect(view).toMatchObject({
    props: { initialSheet: 'delete', publicVapidKey: undefined },
  });
});
