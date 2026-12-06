import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

it('shows a visible fallback and opens the same trusted event', async () => {
  const origin = 'https://app.example.test';
  const href =
    origin +
    '/calendar/events/00000000-0000-4000-8000-000000000001%3Aeffective';
  const listeners = new Map<string, (event: unknown) => void>();
  const show = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL,
    self: {
      location: { origin },
      addEventListener: (name: string, listener: (event: unknown) => void) =>
        listeners.set(name, listener),
      registration: { showNotification: show },
      clients: { matchAll: () => Promise.resolve([]), openWindow },
    },
  });
  let pending: Promise<unknown> | undefined;
  const waitUntil = (work: Promise<unknown>) => {
    pending = work;
  };
  listeners.get('push')?.({
    waitUntil,
    data: {
      json: () => ({
        web_push: 8030,
        notification: { title: 'تنبيه', body: 'نسخة تجريبية', navigate: href },
      }),
    },
  });
  await pending;
  expect(show).toHaveBeenCalledOnce();
  expect(show.mock.calls[0]).toEqual([
    'تنبيه',
    expect.objectContaining({
      data: { navigate: href },
      dir: 'rtl',
      icon: '/icons/roznama-192.png?v=t011',
    }),
  ]);
  listeners.get('notificationclick')?.({
    waitUntil,
    notification: { close: vi.fn(), data: { navigate: href } },
  });
  await pending;
  expect(openWindow).toHaveBeenLastCalledWith(href);
  listeners.get('notificationclick')?.({
    waitUntil,
    notification: {
      close: vi.fn(),
      data: { navigate: 'https://evil.example.test/' },
    },
  });
  await pending;
  expect(openWindow).toHaveBeenLastCalledWith(origin + '/calendar');
});
