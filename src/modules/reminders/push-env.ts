import { createECDH, ECDH } from 'node:crypto';
import { requireFeatureEnv } from '../../server/env/schema';

type Env = Readonly<Record<string, string | undefined>>;
export interface PushEnv {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export function decodeKey(input: string, bytes: number) {
  const decoded = Buffer.from(input, 'base64url');
  if (decoded.length !== bytes || decoded.toString('base64url') !== input)
    throw new Error('Invalid key');
  return decoded;
}

export function decodePublicKey(input: string) {
  const key = decodeKey(input, 65);
  if (key[0] !== 4) throw new Error('Invalid P-256 point');
  ECDH.convertKey(key, 'prime256v1');
  return key;
}

export function optionalPushEnv(input: Env): PushEnv | undefined {
  if (
    ![
      input.VAPID_PUBLIC_KEY,
      input.VAPID_PRIVATE_KEY,
      input.VAPID_SUBJECT,
    ].some((value) => value?.trim())
  )
    return;
  const env = requireFeatureEnv('push', input);
  let point: Buffer;
  try {
    point = decodePublicKey(env.VAPID_PUBLIC_KEY);
  } catch {
    throw new Error('Invalid environment: VAPID_PUBLIC_KEY');
  }
  try {
    const secret = createECDH('prime256v1');
    secret.setPrivateKey(decodeKey(env.VAPID_PRIVATE_KEY, 32));
    if (!secret.getPublicKey().equals(point)) throw new Error('Key mismatch');
  } catch {
    throw new Error('Invalid environment: VAPID_PRIVATE_KEY');
  }
  const subject = URL.parse(env.VAPID_SUBJECT);
  const valid =
    subject &&
    !subject.hash &&
    !subject.username &&
    !subject.password &&
    ((subject.protocol === 'https:' && subject.hostname !== '') ||
      (subject.protocol === 'mailto:' &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(subject.pathname) &&
        !subject.search));
  if (!valid) throw new Error('Invalid environment: VAPID_SUBJECT');
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT,
  };
}
