import { createECDH, randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { createPushSender } from '../../src/modules/reminders/push';

vi.mock('node:dns/promises', () => ({
  lookup: () => new Promise(() => undefined),
}));

it('returns a safe retry when the DNS lookup outlives the send budget', async () => {
  const key = createECDH('prime256v1');
  key.generateKeys();
  const privateKey = Buffer.alloc(32);
  privateKey.set(
    key.getPrivateKey(),
    privateKey.length - key.getPrivateKey().length,
  );
  const push = createPushSender({
    publicKey: key.getPublicKey().toString('base64url'),
    privateKey: privateKey.toString('base64url'),
    subject: 'mailto:fixture@example.test',
  });
  const now = new Date();
  const end = new Date(now.getTime() + 50);
  const result = await push(
    {
      endpoint: 'https://web.push.apple.com/fixture',
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
    { title: 'Fixture', body: 'Fixture', eventId: null },
    {
      id: 'fixture',
      origin: 'http://127.0.0.1:3061',
      now,
      deadline: end,
      expiresAt: end,
    },
  );
  expect(result).toEqual({ state: 'retryable', code: 'push_dns_timeout' });
}, 1500);
