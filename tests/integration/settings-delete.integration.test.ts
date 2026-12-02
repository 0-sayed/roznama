import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getCookies } from 'better-auth/cookies';
import { afterEach, expect, it, vi } from 'vitest';
import * as feedRoute from '../../src/app/cal/[file]/route';
import { POST } from '../../src/app/api/settings/delete/route';
import { deleteAccount } from '../../src/modules/auth/delete-account';
import { requireSession } from '../../src/modules/auth/guards';
import {
  createRoznamaAuth,
  getRoznamaAuth,
} from '../../src/modules/auth/server';
import { writeFeedId } from '../../src/modules/feeds/repository';
import { signFeedId } from '../../src/modules/feeds/token';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../src/modules/preferences/writes';
import type { ProviderResult } from '../../src/modules/reminders/contracts';
import { dispatchDue } from '../../src/modules/reminders/dispatch';
import { withDeliveryGate } from '../../src/modules/reminders/gate';
import { registerPush } from '../../src/modules/reminders/subscriptions';
import { sourceClientDb } from '../../src/modules/sources/repository';
import { closeDb, getPool } from '../../src/server/db/client';
import {
  accounts,
  calendarFeeds,
  changeDeliveries,
  deliveryAttempts,
  dispatchRuns,
  onboardingDrafts,
  preferences,
  pushSubscriptions,
  reminderDeliveries,
  reminderFetchBatches,
  sessions,
  sourceItems,
  users,
  verification,
} from '../../src/server/db/schema';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

vi.mock('../../src/modules/auth/server', async (original) => ({
  ...(await original<typeof import('../../src/modules/auth/server')>()),
  getRoznamaAuth: vi.fn(),
}));
installSourceDatabaseHooks();

const origin = 'http://127.0.0.1:3165';
const now = new Date('2026-12-01T06:00:00Z');
const expiresAt = new Date(now.getTime() + 3_600_000);
const feedKey = 'fixture-delete-feed-key';
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  vi.mocked(getRoznamaAuth).mockReset();
});

async function calendarUser(
  id: string,
  email: string,
  at = now,
  sector?: number,
) {
  await db
    .insert(users)
    .values({ id, email, name: 'Fixture', emailVerified: true });
  cleanups.push(() => db.delete(users).where(eq(users.id, id)));
  await db.transaction(async (tx) => {
    await writeReminderChoices(
      tx,
      id,
      {
        ...defaultChoices(),
        consultation:
          sector === undefined
            ? { mode: 'all', ids: [] }
            : { mode: 'selected', ids: [sector] },
        events: ['close'],
        close: [3],
      },
      at,
    );
    await writeReminderChannel(tx, id, 'email', at);
  });
}

function authFixture() {
  const sent = new Map<string, string>();
  const auth = createRoznamaAuth({
    db,
    origin,
    secret: 'deletion-test-fixture-key-of-sufficient-length',
    sendLoginCode: ({ email, otp }) => {
      sent.set(email, otp);
      return Promise.resolve();
    },
  });
  vi.mocked(getRoznamaAuth).mockReturnValue(auth);
  vi.stubEnv('DATABASE_URL', testDatabaseUrl);
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('CALENDAR_FEED_SECRET', feedKey);
  async function issue(email: string) {
    const response = await auth.api.sendVerificationOTP({
      body: { email, type: 'sign-in' },
      headers: new Headers({ origin }),
      asResponse: true,
    });
    expect(response.status).toBe(200);
    return requiredFixture(sent.get(email));
  }
  async function signIn(email: string) {
    const response = await auth.api.signInEmailOTP({
      body: { email, otp: await issue(email) },
      headers: new Headers({ origin }),
      asResponse: true,
    });
    expect(response.status).toBe(200);
    const cookieName = getCookies(auth.options).sessionToken.name;
    const cookie = requiredFixture(
      response.headers
        .getSetCookie()
        .find((value) => value.startsWith(cookieName + '=')),
    );
    return requiredFixture(cookie.split(';')[0]);
  }
  return { issue, signIn };
}

function deleteRequest(cookie: string, input: unknown, requestOrigin = origin) {
  return POST(
    new Request(origin + '/api/settings/delete', {
      method: 'POST',
      body: JSON.stringify(input),
      headers: {
        origin: requestOrigin,
        'content-type': 'application/json',
        cookie,
      },
    }),
  );
}

it('deletes_personal_rows_and_revokes_every_session', async () => {
  const fixture = await seedCalendar(db, {
    today: '2026-12-01',
    now,
    scenario: 'populated',
  });
  cleanups.push(() => fixture.cleanup());
  const a = randomUUID();
  const b = randomUUID();
  const email = a + '@example.test';
  const other = b + '@example.test';
  await calendarUser(a, email);
  await calendarUser(b, other);
  cleanups.push(() =>
    db
      .delete(verification)
      .where(eq(verification.identifier, 'sign-in-otp-' + email)),
  );
  const { issue, signIn } = authFixture();
  const first = await signIn(email);
  const second = await signIn(email);
  const otherSession = await signIn(other);
  await issue(email);
  await db.insert(accounts).values({
    id: randomUUID(),
    providerId: 'google',
    accountId: randomUUID(),
    userId: a,
  });
  await db.insert(onboardingDrafts).values({
    tokenHash: randomUUID(),
    consumedUserId: a,
    expiresAt,
    consumedAt: now,
  });
  const feed = await db.transaction((tx) => writeFeedId(tx, a, 'open', now));
  const installation = await db.transaction((tx) =>
    registerPush(
      tx,
      a,
      {
        endpoint: 'https://web.push.apple.com/fixture-' + randomUUID(),
        p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
        expiresAt: null,
      },
      now,
    ),
  );

  const reminders = await db
    .select({ id: reminderDeliveries.id })
    .from(reminderDeliveries)
    .where(eq(reminderDeliveries.userId, a));
  expect(reminders.length).toBeGreaterThan(1);
  const claim = {
    state: 'claimed' as const,
    claimToken: randomUUID(),
    claimExpiresAt: expiresAt,
  };
  await db
    .update(reminderDeliveries)
    .set(claim)
    .where(eq(reminderDeliveries.id, requiredFixture(reminders[0]).id));
  const batches = await db
    .insert(reminderFetchBatches)
    .values([
      { startedAt: now, plannedAt: now },
      { startedAt: now, plannedAt: now },
    ])
    .returning();
  cleanups.unshift(async () => {
    for (const row of batches)
      await db
        .delete(reminderFetchBatches)
        .where(eq(reminderFetchBatches.id, row.id));
  });
  await db.insert(changeDeliveries).values(
    batches.map((batch, index) => ({
      batchId: batch.id,
      sourceChangeIds: [randomUUID()],
      eventId: 'fixture-event',
      userId: a,
      channel: 'email' as const,
      dueAt: now,
      nextAttemptAt: now,
      expiresAt,
      ...(index ? claim : {}),
    })),
  );
  await db.insert(deliveryAttempts).values({
    userId: a,
    subscriptionId: installation.id,
    generation: installation.generation,
    testRequestId: randomUUID(),
    ordinal: 1,
    startedAt: now,
    target: { eventId: null, title: 'Fixture', body: 'Fixture' },
  });
  const [aggregate] = await db
    .insert(dispatchRuns)
    .values({ startedAt: now })
    .returning();
  const aggregateId = requiredFixture(aggregate).id;
  cleanups.push(() =>
    db.delete(dispatchRuns).where(eq(dispatchRuns.id, aggregateId)),
  );

  const result = await deleteRequest(first, { confirmed: true });
  expect(result.status).toBe(200);
  expect(
    result.headers
      .getSetCookie()
      .some((cookie) => cookie.includes('Max-Age=0')),
  ).toBe(true);
  for (const cookie of [first, second]) {
    expect(await requireSession(new Headers({ cookie }))).toBeNull();
    expect((await deleteRequest(cookie, { confirmed: true })).status).toBe(403);
  }
  const ownedTables = [
    accounts,
    sessions,
    preferences,
    calendarFeeds,
    pushSubscriptions,
    reminderDeliveries,
    changeDeliveries,
    deliveryAttempts,
  ] as const;
  for (const table of ownedTables)
    expect(
      await db
        .select({ userId: table.userId })
        .from(table)
        .where(eq(table.userId, a)),
    ).toHaveLength(0);
  expect(await db.select().from(users).where(eq(users.id, a))).toHaveLength(0);
  expect(
    await db
      .select()
      .from(onboardingDrafts)
      .where(eq(onboardingDrafts.consumedUserId, a)),
  ).toHaveLength(0);
  expect(
    await db
      .select()
      .from(verification)
      .where(eq(verification.identifier, 'sign-in-otp-' + email)),
  ).toHaveLength(0);
  expect(
    await db
      .select()
      .from(dispatchRuns)
      .where(eq(dispatchRuns.id, aggregateId)),
  ).toHaveLength(1);
  expect(
    await db
      .select()
      .from(sourceItems)
      .where(
        eq(
          sourceItems.officialUrl,
          requiredFixture(Object.values(fixture.records)[0]).url,
        ),
      ),
  ).toHaveLength(1);
  expect(
    (await requireSession(new Headers({ cookie: otherSession })))?.user.id,
  ).toBe(b);
  expect(
    await db.select().from(preferences).where(eq(preferences.userId, b)),
  ).toHaveLength(1);

  const old = await feedRoute.GET(new Request(origin), {
    params: Promise.resolve({
      file: signFeedId(requiredFixture(feed), feedKey) + '.ics',
    }),
  });
  expect(old.status).toBe(404);
  const signedUp = await signIn(email);
  const fresh = requiredFixture(
    await requireSession(new Headers({ cookie: signedUp })),
  ).user.id;
  cleanups.push(() => db.delete(users).where(eq(users.id, fresh)));
  expect(fresh).not.toBe(a);
  expect(
    await db.select().from(preferences).where(eq(preferences.userId, fresh)),
  ).toHaveLength(0);
});

it('drops_claims_before_send_and_waits_for_inflight_send', async () => {
  // The dispatcher claims globally. Use a clock earlier than other fixtures.
  const raceTime = new Date('2000-01-01T06:00:00Z');
  const fixture = await seedCalendar(db, {
    today: '2000-01-01',
    now: raceTime,
    scenario: 'populated',
  });
  cleanups.push(() => fixture.cleanup());
  const pool = getPool(testDatabaseUrl);
  const before = randomUUID();
  await calendarUser(before, before + '@example.test', raceTime, 2);
  const send = vi.fn<(recipient: string) => Promise<ProviderResult>>(() =>
    Promise.resolve({ state: 'accepted', code: 'fixture' }),
  );
  const options = { pool, origin, clock: () => raceTime, email: send };
  let queued: ReturnType<typeof dispatchDue> | undefined;
  try {
    await withDeliveryGate(pool, async (client) => {
      queued = dispatchDue(options);
      await vi.waitFor(async () => {
        const rows = await db
          .select()
          .from(reminderDeliveries)
          .where(eq(reminderDeliveries.userId, before));
        expect(rows.some(({ state }) => state === 'claimed')).toBe(true);
      });
      expect(
        await sourceClientDb(client).transaction((tx) =>
          deleteAccount(tx, before),
        ),
      ).toBe(true);
    });
  } finally {
    await queued;
  }
  expect(send).not.toHaveBeenCalled();

  const during = randomUUID();
  const duringEmail = during + '@example.test';
  await calendarUser(during, duringEmail, raceTime, 2);
  const cookie = await authFixture().signIn(duringEmail);
  const deletionDb = new URL(testDatabaseUrl);
  deletionDb.searchParams.set('application_name', 't005-delete-gate-test');
  vi.stubEnv('DATABASE_URL', deletionDb.href);
  cleanups.push(() => closeDb(deletionDb.href));
  const finish = Promise.withResolvers<ProviderResult>();
  send.mockReturnValue(finish.promise);
  const sending = dispatchDue(options);
  let deletion: Promise<Response> | undefined;
  let deleted: Response | undefined;
  try {
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
    deletion = deleteRequest(cookie, { confirmed: true });
    await vi.waitFor(async () => {
      const waiting = await pool.query(
        `select pid from pg_stat_activity
          where application_name = $1
            and starts_with(query, 'select pg_try_advisory_lock(')`,
        ['t005-delete-gate-test'],
      );
      expect(waiting.rows).toHaveLength(1);
    });
  } finally {
    finish.resolve({ state: 'accepted', code: 'fixture' });
    [deleted] = await Promise.all([deletion, sending]);
  }
  expect(deleted?.status).toBe(200);
  await dispatchDue(options);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0]).toBe(duringEmail);
  expect(
    await db
      .select()
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.userId, during)),
  ).toHaveLength(0);
});

it('discards_the_gate_connection_when_transaction_cleanup_fails', async () => {
  const pool = getPool(testDatabaseUrl);
  let failedPid: number | undefined;
  await expect(
    withDeliveryGate(pool, async (client) => {
      await client.query('begin');
      failedPid = requiredFixture(
        (await client.query<{ pid: number }>('select pg_backend_pid() as pid'))
          .rows[0],
      ).pid;
      throw new Error('fixture rollback failed');
    }),
  ).rejects.toThrow('fixture rollback failed');
  await vi.waitFor(async () => {
    const session = await pool.query(
      'select pid from pg_stat_activity where pid = $1',
      [requiredFixture(failedPid)],
    );
    expect(session.rows).toHaveLength(0);
  });
});

it('rolls_back_or_rejects_without_touching_other_accounts', async () => {
  const a = randomUUID();
  const b = randomUUID();
  await calendarUser(a, a + '@example.test');
  await calendarUser(b, b + '@example.test');
  const { signIn } = authFixture();
  const cookie = await signIn(a + '@example.test');
  expect(
    (
      await deleteRequest(
        cookie,
        { confirmed: true },
        'https://foreign.example.test',
      )
    ).status,
  ).toBe(403);
  expect((await deleteRequest(cookie, { confirmed: false })).status).toBe(400);
  expect(
    (await deleteRequest(cookie, { confirmed: true, userId: b })).status,
  ).toBe(400);
  await expect(
    db.transaction(async (tx) => {
      expect(await deleteAccount(tx, a)).toBe(true);
      throw new Error('fixture rollback');
    }),
  ).rejects.toThrow('fixture rollback');
  expect((await requireSession(new Headers({ cookie })))?.user.id).toBe(a);
  expect(
    await db.select().from(preferences).where(eq(preferences.userId, b)),
  ).toHaveLength(1);
});
