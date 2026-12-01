import { once } from 'node:events';
import { createServer } from 'node:net';
import { expect, it } from 'vitest';
import { createReminderEmailSender } from '../../src/modules/reminders/email';

it('does not connect with an invalid sender and safely retries a stalled greeting', async () => {
  let connections = 0;
  const relay = createServer((socket) => {
    connections++;
    socket.resume();
  });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  try {
    const address = relay.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing relay address');
    const env = {
      BETTER_AUTH_SECRET: 'fixture',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(address.port),
      SMTP_USER: 'fixture',
      SMTP_PASSWORD: 'fixture',
      SMTP_FROM: 'missing-address',
    };
    const now = new Date();
    const policy = {
      origin: 'http://127.0.0.1:3061',
      id: 'fixture',
      now,
      expiresAt: new Date(now.getTime() + 1000),
      deadline: new Date(now.getTime() + 150),
    };
    const target = { eventId: null, title: 'Fixture', body: 'Fixture' };
    expect(
      await createReminderEmailSender(env)(
        'recipient@example.test',
        target,
        policy,
      ),
    ).toEqual({ state: 'retryable', code: 'smtp_config' });
    expect(connections).toBe(0);
    expect(
      await createReminderEmailSender({
        ...env,
        SMTP_FROM: 'sender@example.test',
      })('recipient@example.test', target, policy),
    ).toEqual({ state: 'retryable', code: 'smtp_greeting' });
    expect(connections).toBe(1);
  } finally {
    relay.close();
    await once(relay, 'close');
  }
});
