import { createECDH, randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { optionalPushEnv } from '../../src/modules/reminders/push-env';
import { parsePushSubscription } from '../../src/modules/reminders/push-endpoint';

it('accepts an optional VAPID group and checks that the keys match', () => {
  const keys = createECDH('prime256v1');
  keys.setPrivateKey(randomBytes(31));
  const privateKey = Buffer.alloc(32);
  privateKey.set(
    keys.getPrivateKey(),
    privateKey.length - keys.getPrivateKey().length,
  );
  const env = {
    VAPID_PUBLIC_KEY: keys.getPublicKey().toString('base64url'),
    VAPID_PRIVATE_KEY: privateKey.toString('base64url'),
    VAPID_SUBJECT: 'mailto:fixture@example.test',
  };
  expect(optionalPushEnv({})).toBeUndefined();
  expect(optionalPushEnv(env)?.publicKey).toBe(env.VAPID_PUBLIC_KEY);
  expect(() =>
    optionalPushEnv({ VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY }),
  ).toThrow('VAPID_PRIVATE_KEY');
  expect(() =>
    optionalPushEnv({
      ...env,
      VAPID_PRIVATE_KEY: randomBytes(32).toString('base64url'),
    }),
  ).toThrow('VAPID_PRIVATE_KEY');
});

it('accepts supported HTTPS endpoints and rejects private locations and lookalikes', () => {
  const key = createECDH('prime256v1').generateKeys().toString('base64url');
  const input = {
    expirationTime: null,
    keys: { p256dh: key, auth: randomBytes(16).toString('base64url') },
  };
  expect(
    parsePushSubscription({
      ...input,
      endpoint: 'https://web.push.apple.com/a?b=c',
    }).endpoint,
  ).toBe('https://web.push.apple.com/a?b=c');
  expect(
    parsePushSubscription({
      ...input,
      endpoint: 'https://wns2-par.notify.windows.com/push?token=fixture',
    }).endpoint,
  ).toBe('https://wns2-par.notify.windows.com/push?token=fixture');
  for (const endpoint of [
    'https://notify.windows.com/push',
    'https://lookalikenotify.windows.com/push',
    'https://wns.notify.windows.com.example.test/push',
    'http://wns.notify.windows.com/push',
    'https://u@wns.notify.windows.com/push',
    'https://wns.notify.windows.com:8443/push',
    'https://wns.notify.windows.com/push#fragment',
    'http://web.push.apple.com/a',
    'https://192.168.1.1/a',
    'https://localhost/a',
    'https://evilpush.apple.com/a',
    'https://web.push.apple.com.evil.test/a',
    'https://web.push.apple.com:8443/a',
    'https://u@web.push.apple.com/a',
    'https://web.push.apple.com/a#b',
  ])
    expect(() => parsePushSubscription({ ...input, endpoint })).toThrow();
});
