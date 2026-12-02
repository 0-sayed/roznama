import { z } from 'zod';
import { installationStorageKey } from './foreground-banner';

type AppleWindow = Window & { pushManager?: PushManager };
type AppleNavigator = Navigator & { standalone?: boolean };

export interface PreparedPush {
  manager: PushManager;
  key: Uint8Array<ArrayBuffer>;
  existing: PushSubscription | null;
}

export function pushDevice() {
  return {
    iphone: /\biPhone\b/u.test(navigator.userAgent),
    standalone:
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as AppleNavigator).standalone === true,
  };
}

export function pushPermission(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'denied';
}

export async function preparePush(
  publicKey: string,
): Promise<PreparedPush | null> {
  const { iphone, standalone } = pushDevice();
  if (!iphone || !standalone || !('Notification' in window)) return null;
  const registration =
    'serviceWorker' in navigator
      ? await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      : undefined;
  const manager =
    (window as AppleWindow).pushManager ?? registration?.pushManager;
  if (!manager) return null;
  const padded =
    publicKey.replaceAll('-', '+').replaceAll('_', '/') +
    '='.repeat((4 - (publicKey.length % 4)) % 4);
  return {
    manager,
    key: Uint8Array.from(atob(padded), (character) => character.charCodeAt(0)),
    existing: await manager.getSubscription(),
  };
}

function post(url: string, input: unknown) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function registerPushSubscription(
  request: Promise<PushSubscription>,
): Promise<string> {
  const subscription = (await request).toJSON();
  const response = await post('/api/notifications/subscription', {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? null,
    keys: subscription.keys,
  });
  if (!response.ok) throw new Error('Subscription unavailable');
  const { id } = z.object({ id: z.uuid() }).parse(await response.json());
  try {
    localStorage.setItem(installationStorageKey, id);
  } catch {
    /* The system can still show notifications. */
  }
  return id;
}

export async function saveNotificationChannel(
  channel: 'email' | 'off',
): Promise<void> {
  const response = await post('/api/notifications/channel', { channel });
  if (!response.ok) throw new Error('Channel unavailable');
}

const testStatus = z.enum([
  'accepted',
  'retryable',
  'retired',
  'rejected',
  'unknown',
  'limited',
  'unavailable',
]);

export async function sendInstallationTest(
  installationId: string,
  requestId: string,
) {
  const response = await post('/api/notifications/test', {
    installationId,
    requestId,
  });
  return z.object({ status: testStatus }).parse(await response.json()).status;
}
