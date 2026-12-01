import { expect, it, vi } from 'vitest';
import {
  canStartPush,
  subscribeFromTap,
} from '../../src/modules/reminders/ui/setup-policy';

it('starts a subscription synchronously only for an installed iPhone tap', async () => {
  const state = {
    iphone: true,
    standalone: true,
    permission: 'default' as const,
    ready: true,
  };
  const subscribe = vi
    .fn<(input: PushSubscriptionOptionsInit) => Promise<PushSubscription>>()
    .mockResolvedValue({ endpoint: 'fixture' } as PushSubscription);
  const key = new Uint8Array([7, 8, 9]);
  expect(canStartPush(state)).toBe(true);
  for (const blocked of [
    { ...state, iphone: false },
    { ...state, standalone: false },
    { ...state, ready: false },
    { ...state, permission: 'denied' as const },
  ]) {
    expect(canStartPush(blocked)).toBe(false);
    expect(subscribeFromTap(blocked, { subscribe }, key)).toBeNull();
  }
  expect(subscribe).not.toHaveBeenCalled();
  const request = subscribeFromTap(state, { subscribe }, key);
  expect(subscribe).toHaveBeenCalledExactlyOnceWith({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await expect(request).resolves.toMatchObject({ endpoint: 'fixture' });
});
