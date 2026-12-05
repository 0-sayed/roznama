import { z } from 'zod';
import { isAppleMobile, isStandalone } from '../../pwa/platform';
import { registerServiceWorker } from '../../pwa/ui/service-worker';
import { installationStorageKey } from './foreground-banner';

export interface PreparedPush {
  manager: PushManager;
  key: Uint8Array<ArrayBuffer>;
  existing: PushSubscription | null;
}

export function pushDevice() {
  return {
    ios: isAppleMobile(navigator),
    standalone: isStandalone(),
    supported:
      window.isSecureContext &&
      Boolean(navigator.serviceWorker) &&
      typeof window.PushManager === 'function' &&
      typeof window.Notification === 'function',
  };
}

export function pushPermission(): NotificationPermission {
  return typeof window.Notification === 'function'
    ? window.Notification.permission
    : 'denied';
}

export async function preparePush(
  publicKey: string,
): Promise<PreparedPush | null> {
  const { ios, standalone, supported } = pushDevice();
  if (!supported || (ios && !standalone)) return null;
  const registration = await registerServiceWorker();
  if (!registration) return null;
  const activeRegistration = registration.active
    ? registration
    : await navigator.serviceWorker.ready;
  if (!('pushManager' in activeRegistration)) return null;
  const manager = activeRegistration.pushManager;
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
