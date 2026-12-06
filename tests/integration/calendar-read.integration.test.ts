import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  readCalendarOwner,
  readFilteredEvent,
  readFilteredEvents,
  readNextCalendarDeadline,
  hasFilteredEvents,
} from '../../src/modules/calendar/repository';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { saveChoices } from '../../src/modules/preferences/repository';
import {
  events,
  preferences,
  sourceItems,
  sources,
  users,
} from '../../src/server/db/schema';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
} from './helpers/source-db';

installSourceDatabaseHooks();
let ownerId: string;
let otherId: string;
let fixture: Awaited<ReturnType<typeof seedCalendar>> | undefined;
beforeEach(async () => {
  fixture = undefined;
  ownerId = randomUUID();
  otherId = randomUUID();
  await db.insert(users).values(
    [ownerId, otherId].map((id) => ({
      id,
      name: 'Fixture',
      email: id + '@example.test',
      emailVerified: true,
    })),
  );
  await saveChoices(db, ownerId, {
    ...defaultChoices(),
    consultation: { mode: 'selected', ids: [1] },
  });
  await saveChoices(db, otherId, {
    ...defaultChoices(),
    gazette: { mode: 'all', ids: [] },
    consultation: { mode: 'selected', ids: [] },
    events: ['publish'],
  });
  fixture = await seedCalendar(db, {
    today: '2026-12-02',
    now: new Date('2026-12-02T09:00:00+03:00'),
    scenario: 'populated',
  });
});
afterEach(async () => {
  await fixture?.cleanup();
  for (const id of [ownerId, otherId])
    await db.delete(users).where(eq(users.id, id));
});

test('replaces demo rows left behind by an interrupted capture', async () => {
  const options = {
    today: '2026-12-02',
    now: new Date('2026-12-02T09:00:00+03:00'),
    scenario: 'populated',
  } as const;
  const interrupted = await seedCalendar(db, {
    ...options,
    demoTitles: { todayA: 'First capture' },
  });
  try {
    const restarted = await seedCalendar(db, {
      ...options,
      demoTitles: { todayA: 'Second capture' },
    });
    try {
      expect(restarted.records.todayA).toMatchObject({
        id: requiredFixture(interrupted.records.todayA).id,
        title: 'Second capture',
      });
      expect(
        await db
          .select()
          .from(sourceItems)
          .where(eq(sourceItems.title, 'First capture')),
      ).toEqual([]);
    } finally {
      await restarted.cleanup();
    }
  } finally {
    await interrupted.cleanup();
  }
});

test('filters by owner choices and bounds', async () => {
  const { records } = requiredFixture(fixture);
  const owner = requiredFixture(await readCalendarOwner(db, ownerId));
  const other = requiredFixture(await readCalendarOwner(db, otherId));
  expect(await readCalendarOwner(db, randomUUID())).toBeNull();
  const rows = await readFilteredEvents(db, owner, {
    from: '2026-12-02',
    until: '2026-12-03',
  });
  expect(rows.map(({ id }) => id)).toEqual(
    expect.arrayContaining([
      requiredFixture(records.todayA).id,
      requiredFixture(records.sameDayOpen).id,
    ]),
  );
  expect(rows.map(({ id }) => id)).not.toContain(
    requiredFixture(records.unknown).id,
  );
  const all = await readFilteredEvents(db, owner);
  for (const key of ['unclassified', 'excluded', 'sectorOpen'])
    expect(all.map(({ id }) => id)).not.toContain(
      requiredFixture(records[key]).id,
    );
  const alternate = await readFilteredEvents(db, other);
  expect(alternate.map(({ id }) => id)).toContain(
    requiredFixture(records.unclassified).id,
  );
  expect(
    alternate.every(
      (row) => row.source === 'uqn' && row.type === 'publication',
    ),
  ).toBe(true);
  expect(
    await hasFilteredEvents(db, owner, {
      from: '2026-12-02',
      until: '2026-12-03',
    }),
  ).toBe(true);
  expect(await hasFilteredEvents(db, owner, { from: '2099-01-01' })).toBe(
    false,
  );
});

test('finds the next active deadline across months using owner choices', async () => {
  const { records, today } = requiredFixture(fixture);
  const owner = requiredFixture(await readCalendarOwner(db, ownerId));
  const other = requiredFixture(await readCalendarOwner(db, otherId));
  expect(await readNextCalendarDeadline(db, owner, today)).toMatchObject({
    id: requiredFixture(records.sameDayClose).id,
  });
  expect(await readNextCalendarDeadline(db, other, today)).toBeNull();

  const next = requiredFixture(records.revisionClose);
  await db
    .update(events)
    .set({ schedulable: false })
    .where(eq(events.id, requiredFixture(records.disabledClose).id));
  await db
    .update(events)
    .set({ eventDate: '2027-01-02' })
    .where(eq(events.id, next.id));
  expect(await readNextCalendarDeadline(db, owner, '2026-12-03')).toMatchObject(
    {
      id: next.id,
      day: '2027-01-02',
    },
  );
  expect(await readNextCalendarDeadline(db, owner, '2027-01-03')).toBeNull();
});

test('applies the source alongside owner choices, dates, and deadlines', async () => {
  const owner = requiredFixture(await readCalendarOwner(db, ownerId));
  const restricted = requiredFixture(await readCalendarOwner(db, otherId));
  const from = '2026-12-02';
  for (const source of ['uqn', 'istitlaa'] as const) {
    const rows = await readFilteredEvents(db, owner, { from, source });
    expect([...new Set(rows.map((row) => row.source))]).toEqual([source]);
    expect(
      await readNextCalendarDeadline(db, owner, from, source),
    ).toMatchObject({ source });
  }
  expect(
    await hasFilteredEvents(db, restricted, { from, source: 'istitlaa' }),
  ).toBe(false);
  expect(
    await readNextCalendarDeadline(db, restricted, from, 'istitlaa'),
  ).toBeNull();
});

test('shares the predicate with details and the feed', async () => {
  const { records, today } = requiredFixture(fixture);
  const owner = requiredFixture(await readCalendarOwner(db, ownerId));
  const other = requiredFixture(await readCalendarOwner(db, otherId));
  const id = requiredFixture(records.sameDayClose).id;
  expect(
    (await readFilteredEvents(db, owner, { from: today })).map(
      (entry) => entry.id,
    ),
  ).toContain(id);
  expect(await readFilteredEvent(db, owner, id)).toMatchObject({ id });
  expect(await readFilteredEvent(db, other, id)).toBeNull();
});

test('keeps the closing revision through reopening without writes', async () => {
  const { records } = requiredFixture(fixture);
  const revisionId = requiredFixture(records.revisionClose).id;
  const owner = requiredFixture(await readCalendarOwner(db, ownerId));
  const before = [
    await db.select().from(preferences),
    await db.select().from(events),
    await db.select().from(sources),
  ];
  expect(await readFilteredEvent(db, owner, revisionId)).toMatchObject({
    id: revisionId,
    scheduleVersion: 3,
    closingChange: { oldDay: '2026-12-06', newDay: '2026-12-09' },
  });
  expect(
    await readFilteredEvent(
      db,
      owner,
      requiredFixture(records.sameDayClose).id,
    ),
  ).toMatchObject({ closingChange: null });
  expect([
    await db.select().from(preferences),
    await db.select().from(events),
    await db.select().from(sources),
  ]).toEqual(before);
});
