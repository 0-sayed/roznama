import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { writeReminderChannel } from '../../src/modules/preferences/writes';
import { readForeground } from '../../src/modules/reminders/foreground';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import { registerPush } from '../../src/modules/reminders/subscriptions';
import { sendTestNotification } from '../../src/modules/reminders/test-notification';
import { getPool } from '../../src/server/db/client';
import { users } from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

it('limits test notifications and foreground acceptance to the active owned installation', async () => {
  const owner = randomUUID();
  const stranger = randomUUID();
  const now = new Date('2026-12-01T06:00:00Z');
  const origin = 'http://127.0.0.1:3061';
  const pool = getPool(testDatabaseUrl);
  const push = vi
    .fn()
    .mockResolvedValue({ state: 'accepted', code: 'push_accepted' });
  await sourceDb.insert(users).values(
    [owner, stranger].map((id) => ({
      id,
      name: 'Fixture',
      email: id + '@example.test',
    })),
  );
  try {
    const installation = await sourceDb.transaction(async (tx) => {
      await lockDeliveryWrites(tx);
      const saved = await registerPush(
        tx,
        owner,
        {
          endpoint: 'https://web.push.apple.com/test-http',
          auth: 'fixture',
          p256dh: 'fixture',
          expiresAt: null,
        },
        now,
      );
      await writeReminderChannel(tx, owner, 'push', now);
      await writeReminderChannel(tx, stranger, 'push', now);
      return saved;
    });
    const request = {
      requestId: randomUUID(),
      installationId: installation.id,
    };
    const send = (id: string, input = request) =>
      sendTestNotification({ pool, clock: () => now, origin, push }, id, input);
    expect(await send(stranger)).toBe('unavailable');
    expect(await send(owner)).toBe('accepted');
    expect(await send(owner)).toBe('accepted');
    expect(await send(owner, { ...request, requestId: randomUUID() })).toBe(
      'limited',
    );
    expect(push).toHaveBeenCalledOnce();
    const after = new Date(now.getTime() - 1000).toISOString();
    const data = await readForeground(sourceDb, {
      userId: owner,
      installationId: installation.id,
      after,
      now,
      origin,
    });
    if (!data) throw new Error('Missing foreground delivery');
    expect(data.items).toEqual([
      expect.objectContaining({ absoluteHref: origin + '/calendar' }),
    ]);
    expect(
      await readForeground(sourceDb, {
        userId: stranger,
        installationId: installation.id,
        after,
        now,
        origin,
      }),
    ).toBeNull();
    expect(
      (
        await readForeground(sourceDb, {
          userId: owner,
          installationId: installation.id,
          after: data.cursor,
          now,
          origin,
        })
      )?.items,
    ).toEqual([]);
    await sourceDb.transaction((tx) =>
      writeReminderChannel(tx, owner, 'off', now),
    );
    expect(
      await readForeground(sourceDb, {
        userId: owner,
        installationId: installation.id,
        after,
        now,
        origin,
      }),
    ).toBeNull();
  } finally {
    for (const id of [owner, stranger])
      await sourceDb.delete(users).where(eq(users.id, id));
  }
});
