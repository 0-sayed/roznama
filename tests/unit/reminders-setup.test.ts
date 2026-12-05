import { expect, it, vi } from 'vitest';
import { pushDevice } from '../../src/modules/reminders/ui/notification-client';
import {
  canStartPush,
  matchesApplicationKey,
  subscribeFromTap,
} from '../../src/modules/reminders/ui/setup-policy';

it('detects push capabilities independently of standalone mode on desktop', () => {
  const browser = {
    isSecureContext: true,
    matchMedia: () => ({ matches: false }),
    PushManager: vi.fn(),
    Notification: vi.fn(),
  };
  const device = {
    userAgent: 'Desktop Chromium',
    platform: 'Win32',
    maxTouchPoints: 0,
    serviceWorker: {},
  };
  vi.stubGlobal('navigator', device);
  try {
    vi.stubGlobal('window', browser);
    expect(pushDevice()).toEqual({
      ios: false,
      standalone: false,
      supported: true,
    });
    for (const unsupported of [
      { ...browser, isSecureContext: false },
      { ...browser, PushManager: undefined },
      { ...browser, Notification: undefined },
    ]) {
      vi.stubGlobal('window', unsupported);
      expect(pushDevice().supported).toBe(false);
    }
    vi.stubGlobal('window', browser);
    vi.stubGlobal('navigator', { ...device, serviceWorker: undefined });
    expect(pushDevice().supported).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('requires the current VAPID key when reusing a subscription', () => {
  const key = new Uint8Array([1, 2, 3]);
  expect(matchesApplicationKey(key, key.buffer)).toBe(true);
  expect(matchesApplicationKey(key, new Uint8Array([1, 2, 4]).buffer)).toBe(
    false,
  );
  expect(matchesApplicationKey(key, null)).toBe(false);
});

it('starts a subscription synchronously on supported browsers and requires installation only on iOS', async () => {
  const state = {
    ios: true,
    supported: true,
    standalone: true,
    permission: 'default' as const,
    ready: true,
  };
  const subscribe = vi
    .fn<(input: PushSubscriptionOptionsInit) => Promise<PushSubscription>>()
    .mockResolvedValue({ endpoint: 'fixture' } as PushSubscription);
  const key = new Uint8Array([7, 8, 9]);
  expect(canStartPush(state)).toBe(true);
  const browserTab = { ...state, ios: false, standalone: false };
  expect(canStartPush(browserTab)).toBe(true);
  for (const blocked of [
    { ...state, standalone: false },
    { ...browserTab, supported: false },
    { ...state, ready: false },
    { ...state, permission: 'denied' as const },
  ]) {
    expect(canStartPush(blocked)).toBe(false);
    expect(subscribeFromTap(blocked, { subscribe }, key)).toBeNull();
  }
  expect(subscribe).not.toHaveBeenCalled();
  const request = subscribeFromTap(browserTab, { subscribe }, key);
  expect(subscribe).toHaveBeenCalledExactlyOnceWith({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await expect(request).resolves.toMatchObject({ endpoint: 'fixture' });
});
