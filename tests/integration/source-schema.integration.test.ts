import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import {
  events,
  sourceChanges,
  sourceFetchRequests,
  sourceItems,
  sourceRuns,
  sources,
  users,
} from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
} from './helpers/source-db';

installSourceDatabaseHooks();

const now = new Date('2026-12-01T09:00:00+03:00');
const article = {
  sourceId: 'uqn' as const,
  externalId: '100',
  title: 'مثال',
  officialUrl: 'https://www.uqn.gov.sa/decisions-and-regulations/100',
  lastObservedAt: now,
  evidence: {
    source: 'uqn' as const,
    publication: '2026-12-01',
    publicationRaw: {
      rss: null,
      gregorian: null,
      hijri: null,
      published: null,
      modified: null,
      widget: null,
      widgetHijri: null,
    },
    detailParserVersion: 1,
    detailValidators: {},
    multipleClauses: false,
    effect: {
      state: 'unknown' as const,
      date: null,
      clause: null,
      portalDateRaw: null,
      reason: 'missing' as const,
    },
  },
};

it('preserves T001 and enforces natural item keys and date-only events', async () => {
  expect(await db.select({ id: users.id }).from(users).limit(1)).toBeInstanceOf(
    Array,
  );
  expect((await db.select().from(sources)).map(({ id }) => id).sort()).toEqual([
    'istitlaa',
    'uqn',
  ]);
  const id = randomUUID();
  await db.insert(sourceItems).values({ id, ...article });
  await expect(
    db.insert(sourceItems).values({ ...article, id: randomUUID() }),
  ).rejects.toThrow();
  const event = {
    id: id + ':publication',
    sourceItemId: id,
    type: 'publication' as const,
    eventDate: '2026-12-01',
    scheduleVersion: 1,
    schedulable: false,
  };
  await db.insert(events).values(event);
  expect((await db.select().from(events))[0]).toMatchObject({
    eventDate: '2026-12-01',
    scheduleVersion: 1,
  });
  await expect(
    db.insert(events).values({ ...event, id: 'duplicate-natural-key' }),
  ).rejects.toThrow();
  await expect(db.update(events).set({ scheduleVersion: 0 })).rejects.toThrow();
});

it('preserves run and revision history after an event is withdrawn', async () => {
  const itemId = randomUUID();
  const runId = randomUUID();
  const eventId = itemId + ':effective';
  await db.insert(sourceItems).values({ id: itemId, ...article });
  const run = {
    sourceId: 'uqn' as const,
    runKey: 'scheduled:slot',
    attempt: 1,
    trigger: 'scheduled' as const,
    mode: 'normal' as const,
    outcome: 'succeeded' as const,
    startedAt: now,
    finishedAt: now,
  };
  await db.insert(sourceRuns).values({ id: runId, ...run });
  await expect(
    db
      .insert(sourceRuns)
      .values({ id: randomUUID(), ...run, outcome: 'incomplete' }),
  ).rejects.toMatchObject({
    cause: { code: '23505', constraint: 'source_runs_attempt_key' },
  });
  await expect(
    db.insert(sourceRuns).values({ id: randomUUID(), ...run, attempt: 2 }),
  ).rejects.toMatchObject({
    cause: { code: '23505', constraint: 'source_runs_success_key' },
  });
  await db.insert(events).values({
    id: eventId,
    sourceItemId: itemId,
    type: 'effective',
    eventDate: '2026-12-01',
    scheduleVersion: 1,
    schedulable: true,
  });
  await db.insert(sourceChanges).values({
    runId,
    itemId,
    eventId,
    kind: 'effective_withdrawn',
    factKey: 'effective:withdrawn',
    oldDate: '2026-12-01',
    version: 2,
    observedAt: now,
    silent: false,
    immediateEligible: false,
  });
  await db.delete(events).where(eq(events.id, eventId));
  expect(await db.select().from(sourceChanges)).toMatchObject([
    { eventId, oldDate: '2026-12-01', version: 2 },
  ]);
});

it('allows separate source requests but prevents duplicate outstanding requests', async () => {
  const pending = {
    sourceId: 'uqn' as const,
    mode: 'normal' as const,
    queuedAt: now,
  };
  await db.insert(sourceFetchRequests).values(pending);
  await expect(
    db.insert(sourceFetchRequests).values({ ...pending, state: 'claimed' }),
  ).rejects.toThrow();
  await db
    .insert(sourceFetchRequests)
    .values({ ...pending, sourceId: 'istitlaa' });
  expect(await db.select().from(sourceFetchRequests)).toHaveLength(2);
});
