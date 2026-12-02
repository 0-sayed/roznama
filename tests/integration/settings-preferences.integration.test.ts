import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../../src/app/api/settings/preferences/route';
import { requireSession } from '../../src/modules/auth/guards';
import {
  readCalendarOwner,
  readFilteredEvents,
} from '../../src/modules/calendar/repository';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { readPreferences } from '../../src/modules/preferences/repository';
import {
  saveSettings,
  type SettingsPatch,
} from '../../src/modules/preferences/settings';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../src/modules/preferences/writes';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import { reminderDeliveries, users } from '../../src/server/db/schema';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

vi.mock('../../src/modules/auth/guards', () => ({ requireSession: vi.fn() }));
installSourceDatabaseHooks();

const origin = 'http://127.0.0.1:3165';
const now = new Date('2026-12-01T05:00:00Z');
let a: string;
let b: string;

beforeEach(async () => {
  a = randomUUID();
  b = randomUUID();
  await db.insert(users).values(
    [a, b].map((id) => ({
      id,
      name: 'Fixture',
      email: id + '@example.test',
    })),
  );
  await db.transaction(async (tx) => {
    for (const id of [a, b]) {
      await writeReminderChoices(
        tx,
        id,
        { ...defaultChoices(), close: [3] },
        now,
      );
      await writeReminderChannel(tx, id, 'email', now);
    }
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.mocked(requireSession).mockReset();
  if (a) await db.delete(users).where(eq(users.id, a));
  if (b) await db.delete(users).where(eq(users.id, b));
});

it('saves_filters_and_reconciles_at_commit', async () => {
  const fixture = await seedCalendar(db, {
    now,
    today: '2026-12-01',
    scenario: 'populated',
  });
  try {
    const selection: Extract<SettingsPatch, { section: 'choices' }>['choices'] =
      {
        gazette: { mode: 'all', ids: [] },
        consultation: { mode: 'selected', ids: [1] },
        events: ['publish', 'close'],
      };
    await db.transaction((tx) =>
      saveSettings(tx, a, { section: 'choices', choices: selection }, now),
    );
    await db.transaction((tx) =>
      saveSettings(
        tx,
        a,
        { section: 'reminders', choices: { effect: [], close: [1] } },
        now,
      ),
    );
    const owner = requiredFixture(await readCalendarOwner(db, a));
    expect(owner).toBeTruthy();
    const ids = new Set(Object.values(fixture.records).map((item) => item.id));
    const rows = (await readFilteredEvents(db, owner)).filter((row) =>
      ids.has(row.id),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.every(
        ({ type, taxonomyId }) =>
          type === 'publication' ||
          (type === 'consultation_close' && taxonomyId === '1'),
      ),
    ).toBe(true);
    const deliveries = await db
      .select()
      .from(reminderDeliveries)
      .where(eq(reminderDeliveries.userId, a));
    expect(
      deliveries.some(
        (row) => row.leadDays === 3 && row.state === 'superseded',
      ),
    ).toBe(true);
    const updated = deliveries.filter(
      (row) => row.leadDays === 1 && row.state === 'pending',
    );
    expect(updated.length).toBeGreaterThan(0);
    expect(
      updated.every(({ dueAt }) =>
        dueAt.toISOString().endsWith('T06:00:00.000Z'),
      ),
    ).toBe(true);
  } finally {
    await fixture.cleanup();
  }
});

it('merges_independent_slices_under_the_delivery_gate', async () => {
  let second!: Promise<string>;
  await db.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    second = db.transaction((other) =>
      saveSettings(
        other,
        a,
        { section: 'reminders', choices: { effect: [1], close: [] } },
        now,
      ),
    );
    await saveSettings(
      tx,
      a,
      {
        section: 'choices',
        choices: {
          gazette: defaultChoices().gazette,
          consultation: defaultChoices().consultation,
          events: ['effect'],
        },
      },
      now,
    );
  });
  expect(await second).toBe('saved');
  expect(await readPreferences(db, a)).toMatchObject({
    choices: { events: ['effect'], effect: [1], close: [] },
    channel: 'email',
  });
});

it('rejects_invalid_or_foreign_edit', async () => {
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('DATABASE_URL', testDatabaseUrl);
  const call = (body: unknown, requestOrigin = origin) =>
    POST(
      new Request(origin + '/api/settings/preferences', {
        method: 'POST',
        headers: { origin: requestOrigin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  const patch = { section: 'reminders', choices: { effect: [1], close: [1] } };
  vi.mocked(requireSession).mockResolvedValue(null);
  expect((await call(patch)).status).toBe(403);
  vi.mocked(requireSession).mockResolvedValue({
    user: { id: a },
  } as NonNullable<Awaited<ReturnType<typeof requireSession>>>);
  expect((await call(patch, 'https://foreign.example.test')).status).toBe(403);
  expect((await call({ ...patch, userId: b })).status).toBe(400);
  expect(
    (await call({ ...patch, choices: { effect: [2], close: [] } })).status,
  ).toBe(400);
  expect((await call(patch)).status).toBe(200);
  expect((await readPreferences(db, a))?.choices.close).toEqual([1]);
  expect((await readPreferences(db, b))?.choices.close).toEqual([3]);
});
