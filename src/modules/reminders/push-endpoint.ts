import { z } from 'zod';
import { decodeKey, decodePublicKey } from './push-env';

export interface PushSubscriptionInput {
  endpoint: string;
  expiresAt: Date | null;
  p256dh: string;
  auth: string;
}

const shape = z.strictObject({
  endpoint: z.string().max(2048),
  expirationTime: z.number().int().positive().max(8.64e15).nullable(),
  keys: z.strictObject({
    p256dh: z.string().max(87),
    auth: z.string().max(22),
  }),
});

export function pushEndpoint(input: string) {
  const url = URL.parse(input);
  const host = url?.hostname ?? '';
  const allowed =
    host === 'fcm.googleapis.com' ||
    host === 'updates.push.services.mozilla.com' ||
    ((host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com')) &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/u.test(host));
  if (
    url?.protocol !== 'https:' ||
    !allowed ||
    url.username ||
    url.password ||
    url.hash ||
    url.port ||
    input.includes('#')
  ) {
    throw new Error('Unsupported push endpoint');
  }
  return url;
}

export function parsePushSubscription(input: unknown): PushSubscriptionInput {
  const { endpoint, expirationTime, keys } = shape.parse(input);
  decodePublicKey(keys.p256dh);
  decodeKey(keys.auth, 16);
  return {
    endpoint: pushEndpoint(endpoint).href,
    expiresAt: expirationTime === null ? null : new Date(expirationTime),
    ...keys,
  };
}
