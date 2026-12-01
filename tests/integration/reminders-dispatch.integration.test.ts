import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, it } from 'vitest';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../src/modules/preferences/writes';
import { claimDue } from '../../src/modules/reminders/claims';
import { dispatchDue } from '../../src/modules/reminders/dispatch';
import { registerPush } from '../../src/modules/reminders/subscriptions';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import { getPool } from '../../src/server/db/client';
import {
  deliveryAttempts,
  pushSubscriptions,
  reminderDeliveries,
  users,
} from '../../src/server/db/schema';
import { seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();
let clean: (() => Promise<void>) | undefined;
afterEach(async () => {
  await clean?.();
  clean = undefined;
});

const base = new Date('2026-12-01T06:00:00Z');
async function setup(channel: 'push' | 'email') {
  const id = randomUUID();
  const fixture = await seedCalendar(sourceDb, {
    today: '2026-12-01',
    now: base,
    scenario: 'populated',
  });
  clean = async () => {
    await sourceDb.delete(users).where(eq(users.id, id));
    await fixture.cleanup();
  };
  await sourceDb.insert(users).values({
    id,
    name: 'Fixture',
    email: id + '@example.test',
    emailVerified: true,
  });
  await sourceDb.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    await writeReminderChoices(
      tx,
      id,
      {
        ...defaultChoices(),
        gazette: { mode: 'selected', ids: [] },
        consultation: { mode: 'all', ids: [] },
        events: ['close'],
        close: [3],
      },
      base,
    );
    await writeReminderChannel(tx, id, channel, base);
  });
  return id;
}

it('claims under overlap and accounts for provider acceptance once per eligible reminder', async () => {
  const id = await setup('email');
  const seen: string[] = [];
  const run = () =>
    dispatchDue({
      pool: getPool(testDatabaseUrl),
      clock: () => base,
      origin: 'http://127.0.0.1:3061',
      email: (_to, target) => {
        seen.push(target.eventId ?? 'none');
        return Promise.resolve({ state: 'accepted', code: 'smtp_accepted' });
      },
    });
  await Promise.all([run(), run()]);
  expect(seen.length).toBeGreaterThan(0);
  expect(new Set(seen).size).toBe(seen.length);
  expect(
    await sourceDb
      .select()
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.userId, id)),
  ).toHaveLength(seen.length);
});

it('fences a claim superseded by a channel write before delivery', async () => {
  const id = await setup('email');
  const [claimed] = await sourceDb.transaction((tx) => claimDue(tx, base, 1));
  expect(claimed).toBeDefined();
  await sourceDb.transaction((tx) => writeReminderChannel(tx, id, 'off', base));
  await dispatchDue({
    pool: getPool(testDatabaseUrl),
    origin: 'http://127.0.0.1:3061',
    clock: () => new Date(base.getTime() + 600_000),
    email: () => Promise.reject(new Error('Unexpected send')),
  });
  expect(
    await sourceDb
      .select()
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.userId, id)),
  ).toEqual([]);
  expect(
    (
      await sourceDb
        .select()
        .from(reminderDeliveries)
        .where(eq(reminderDeliveries.userId, id))
    ).every(({ state }) => state === 'superseded'),
  ).toBe(true);
});

it('retires one generation, retries the other, and caps attempts', async () => {
  const id = await setup('push');
  await sourceDb.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    for (const type of ['terminal', 'retry']) {
      await registerPush(
        tx,
        id,
        {
          endpoint: 'https://web.push.apple.com/' + type,
          expiresAt: null,
          p256dh: 'fixture',
          auth: 'fixture',
        },
        base,
      );
    }
  });
  const calls = { terminal: 0, retry: 0 };
  for (const minutes of [0, 15, 30, 45, 60, 75]) {
    await dispatchDue({
      pool: getPool(testDatabaseUrl),
      origin: 'http://127.0.0.1:3061',
      clock: () => new Date(base.getTime() + minutes * 60_000),
      push: ({ endpoint }) => {
        if (endpoint.endsWith('/terminal')) {
          calls.terminal++;
          return Promise.resolve({ state: 'retired', code: 'push_410' });
        }
        calls.retry++;
        return Promise.resolve({ state: 'retryable', code: 'push_5xx' });
      },
    });
  }
  const rows = await sourceDb
    .select()
    .from(reminderDeliveries)
    .where(eq(reminderDeliveries.userId, id));
  const due = rows.filter(
    (row) => row.dueAt.getTime() === base.getTime(),
  ).length;
  expect(calls).toEqual({ terminal: 1, retry: due * 3 });
  const subscriptions = await sourceDb
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, id));
  expect(
    subscriptions.find(({ endpoint }) => endpoint.endsWith('/terminal'))
      ?.active,
  ).toBe(false);
});
