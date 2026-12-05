import { createECDH, randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  createPushSender,
  publicPushAddress,
} from '../../src/modules/reminders/push';
import { startPushFixture } from '../fixtures/reminders/push-fixture';

it.each(['web.push.apple.com', 'wns2-par.notify.windows.com'])(
  'uses encrypted Web Push with %s and classifies fixture outcomes',
  async (host) => {
    const fixture = await startPushFixture([
      201,
      404,
      410,
      429,
      500,
      'timeout',
    ]);
    const vapid = createECDH('prime256v1');
    vapid.generateKeys();
    const privateKey = Buffer.alloc(32);
    privateKey.set(
      vapid.getPrivateKey(),
      privateKey.length - vapid.getPrivateKey().length,
    );
    const push = createPushSender(
      {
        subject: 'mailto:fixture@example.test',
        publicKey: vapid.getPublicKey().toString('base64url'),
        privateKey: privateKey.toString('base64url'),
      },
      fixture.dial,
    );
    const installation = {
      endpoint: `https://${host}/only-a-test`,
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    };
    const now = new Date();
    try {
      const states = [];
      for (let index = 0; index < 6; index++) {
        states.push(
          await push(
            installation,
            { eventId: null, title: 'اختبار', body: 'اختبار' },
            {
              origin: 'http://127.0.0.1:3061',
              id: 'test',
              now,
              deadline: new Date(Date.now() + 700),
            },
          ),
        );
      }
      expect(states.map(({ state }) => state)).toEqual([
        'accepted',
        'retired',
        'retired',
        'retryable',
        'retryable',
        'unknown',
      ]);
      expect(states[3]?.retryAfterAt).toEqual(
        new Date(now.getTime() + 2_400_000),
      );
      expect(fixture.requests).toHaveLength(6);
      expect(
        fixture.requests.every(
          ({ encoding, body }) =>
            encoding === 'aes128gcm' &&
            body.length > 0 &&
            !body.includes(Buffer.from('اختبار')),
        ),
      ).toBe(true);
    } finally {
      await fixture.close();
    }
  },
);

it('rejects non-public addresses before dialing', () => {
  for (const ip of [
    '127.0.0.1',
    '100.64.1.10',
    '192.168.1.1',
    '169.254.169.254',
    '::1',
    '::ffff:192.168.1.2',
    'fc00::3',
    'fe80::1',
    '2001:db8::1',
  ]) {
    expect(publicPushAddress(ip), ip).toBe(false);
  }
  expect(publicPushAddress('8.8.8.8')).toBe(true);
  expect(publicPushAddress('2606:4700::1')).toBe(true);
});
