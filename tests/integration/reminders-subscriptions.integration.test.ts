import { createECDH, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import {
  registerPush,
  retirePush,
} from '../../src/modules/reminders/subscriptions';
import { pushSubscriptions, users } from '../../src/server/db/schema';
import { installSourceDatabaseHooks, sourceDb } from './helpers/source-db';

installSourceDatabaseHooks();

it('keeps an identical installation and fences a transferred endpoint', async () => {
  const key = createECDH('prime256v1').generateKeys().toString('base64url');
  const input = {
    endpoint: 'https://web.push.apple.com/test-subs',
    expiresAt: null,
    p256dh: key,
    auth: randomBytes(16).toString('base64url'),
  };
  const now = new Date('2026-12-01T05:00:00Z');
  await sourceDb.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    await tx.insert(users).values([
      { id: 'subs-a', name: 'Fixture A', email: 'subs-a@example.test' },
      { id: 'subs-b', name: 'Fixture B', email: 'subs-b@example.test' },
    ]);
    const first = await registerPush(tx, 'subs-a', input, now);
    const replay = await registerPush(tx, 'subs-a', input, now);
    const moved = await registerPush(tx, 'subs-b', input, now);
    expect(replay.generation).toBe(first.generation);
    expect(moved.id).toBe(first.id);
    expect(moved.generation).toBe(first.generation + 1);
    await retirePush(tx, first.id, first.generation);
    const [current] = await tx
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, first.id));
    expect(current).toMatchObject({ userId: 'subs-b', active: true });
    await tx.delete(users).where(eq(users.id, 'subs-a'));
    await tx.delete(users).where(eq(users.id, 'subs-b'));
  });
});
