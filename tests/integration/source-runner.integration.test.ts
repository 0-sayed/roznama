import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { createPortalGet, PortalFailure } from '../../src/modules/sources/http';
import {
  readSourceHealth,
  runSourceFetches,
} from '../../src/modules/sources/runner';
import type { PortalGet, SourceId } from '../../src/modules/sources/types';
import { getPool } from '../../src/server/db/client';
import {
  events,
  sourceChanges,
  sourceFetchRequests,
  sourceRuns,
  sources,
} from '../../src/server/db/schema';
import { portalFixtureFetch } from '../fixtures/sources/transport.mjs';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

const morning = new Date('2026-12-12T07:30:00+03:00');
const evening = new Date('2026-12-12T17:30:00+03:00');

it('leaves a late manual request queued while a scheduled traversal holds the source lock', async () => {
  const entered = Promise.withResolvers<undefined>();
  const proceed = Promise.withResolvers<undefined>();
  const owner = job({
    getForSource: (source, signal) => {
      const get = getter(source, signal);
      return async (url, validators) => {
        if (source === 'uqn' && url.pathname === '/rssFeed/21') {
          entered.resolve(undefined);
          await proceed.promise;
        }
        return get(url, validators);
      };
    },
  });
  try {
    await entered.promise;
    await db
      .insert(sourceFetchRequests)
      .values({ sourceId: 'uqn', mode: 'silent' });
    expect((await job()).sources.uqn).toBe('locked');
    expect(await db.select().from(sourceFetchRequests)).toMatchObject([
      { state: 'pending' },
    ]);
  } finally {
    proceed.resolve(undefined);
  }
  expect((await owner).ok).toBe(true);
  expect(await db.select().from(sourceFetchRequests)).toMatchObject([
    { state: 'pending' },
  ]);
  expect((await job()).sources.uqn).toBe('succeeded');
  expect(await db.select().from(sourceFetchRequests)).toMatchObject([
    { state: 'succeeded' },
  ]);
  expect(
    await db.select().from(sourceRuns).where(eq(sourceRuns.sourceId, 'uqn')),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ trigger: 'scheduled', scheduledSlot: morning }),
      expect.objectContaining({
        trigger: 'manual',
        scheduledSlot: null,
        mode: 'silent',
      }),
    ]),
  );
});
const log = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
function getter(
  source: SourceId,
  signal: AbortSignal,
  fetch: typeof globalThis.fetch = portalFixtureFetch,
) {
  return createPortalGet(source, {
    userAgent: 'Roznama fixture (test@example.test)',
    signal,
    fetch,
    sleep: () => Promise.resolve(),
  });
}
function job(options: Partial<Parameters<typeof runSourceFetches>[0]> = {}) {
  return runSourceFetches({
    databaseUrl: testDatabaseUrl,
    now: () => morning,
    mode: 'normal',
    getForSource: getter,
    log,
    ...options,
  });
}

it('covers both Riyadh slots and skips the same successful run without rewriting freshness', async () => {
  expect((await job()).ok).toBe(true);
  const counts = await db.select().from(events);
  const firstChanges = await db.select().from(sourceChanges);
  expect(firstChanges.length).toBeGreaterThan(0);
  expect(
    firstChanges.every((record) => record.silent && !record.immediateEligible),
  ).toBe(true);
  const later = new Date(morning.getTime() + 300_000);
  const rejectUnexpected = vi.fn<() => PortalGet>(() => {
    throw Error('Unexpected duplicate fetch');
  });
  expect(
    (await job({ now: () => later, getForSource: rejectUnexpected })).ok,
  ).toBe(true);
  expect(rejectUnexpected).not.toHaveBeenCalled();
  expect(
    (await db.select().from(sources)).every(
      ({ lastSuccessAt }) => lastSuccessAt?.getTime() === morning.getTime(),
    ),
  ).toBe(true);
  expect(
    (await readSourceHealth(db, new Date(evening.getTime() + 3_700_000))).every(
      ({ schedule }) => schedule === 'missed',
    ),
  ).toBe(true);
  expect((await job({ now: () => evening })).ok).toBe(true);
  expect(await db.select().from(events)).toEqual(counts);
  expect(await db.select().from(sourceChanges)).toEqual(firstChanges);
  expect(
    (await db.select().from(sources)).every(
      ({ lastSuccessAt }) => lastSuccessAt?.getTime() === evening.getTime(),
    ),
  ).toBe(true);
  const slots = await db.select().from(sourceRuns);
  expect(
    slots.map(({ scheduledSlot }) => scheduledSlot?.toISOString()).sort(),
  ).toEqual([
    morning.toISOString(),
    morning.toISOString(),
    evening.toISOString(),
    evening.toISOString(),
  ]);
  expect(
    (
      await readSourceHealth(db, new Date(evening.getTime() + 19 * 3_600_000))
    ).every(({ stale }) => stale),
  ).toBe(true);
});

it.each([
  [403, 'forbidden', 24],
  [429, 'rate_limited', 13],
  ['timeout', 'timeout', 10],
] as const)(
  'keeps failed source data and completes the healthy peer on %s',
  async (status, issue, pauseHours) => {
    expect((await job()).ok).toBe(true);
    const [original] = await db
      .select()
      .from(sources)
      .where(eq(sources.id, 'uqn'));
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      if (status === 'timeout')
        return Promise.reject(
          new DOMException('fixture timeout', 'TimeoutError'),
        );
      return Promise.resolve(
        new Response(null, {
          status,
          headers: { 'retry-after': String(13 * 3600) },
        }),
      );
    });
    // A fixed clock applies to runner observations. The transport uses real time for HTTP Retry-After.
    const result = await job({
      now: () => evening,
      getForSource: (source, signal) =>
        source === 'uqn'
          ? status === 'timeout'
            ? getter(source, signal, fetch)
            : () =>
                Promise.reject(
                  new PortalFailure(
                    issue,
                    new Date(evening.getTime() + pauseHours * 3_600_000),
                  ),
                )
          : getter(source, signal),
    });
    expect(result.ok).toBe(false);
    if (status === 'timeout') expect(fetch).toHaveBeenCalledTimes(2);
    const [previous] = await db
      .select()
      .from(sources)
      .where(eq(sources.id, 'uqn'));
    expect(previous?.lastSuccessAt).toEqual(original?.lastSuccessAt);
    expect(previous?.blockedUntil?.getTime()).toBeGreaterThanOrEqual(
      evening.getTime() + pauseHours * 3_600_000,
    );
    expect(
      (await db.select().from(sources).where(eq(sources.id, 'istitlaa')))[0]
        ?.lastSuccessAt,
    ).toEqual(evening);
    expect(
      (
        await readSourceHealth(db, new Date(evening.getTime() + 3_700_000))
      ).find(({ source }) => source === 'uqn'),
    ).toMatchObject({ lastRun: { outcome: 'incomplete', issue } });
  },
);

it('coalesces a queued silent manual request under a shared session lock', async () => {
  await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'uqn', mode: 'silent', queuedAt: morning });
  const entered = Promise.withResolvers<undefined>();
  const proceed = Promise.withResolvers<undefined>();
  const uqnCalls = vi.fn();
  const getForSource = (source: SourceId, signal: AbortSignal): PortalGet => {
    const get = getter(source, signal);
    return async (url, validators) => {
      if (source === 'uqn') {
        uqnCalls(url.pathname);
        if (url.pathname === '/rssFeed/21') {
          entered.resolve(undefined);
          await proceed.promise;
        }
      }
      return get(url, validators);
    };
  };
  const owner = job({ getForSource });
  try {
    await entered.promise;
    const other = await job({ getForSource });
    expect(other.sources.uqn).toBe('locked');
  } finally {
    proceed.resolve(undefined);
  }
  expect((await owner).ok).toBe(true);
  expect(
    uqnCalls.mock.calls.filter(([path]) => path === '/rssFeed/21'),
  ).toHaveLength(1);
  expect(
    await db.select().from(sourceRuns).where(eq(sourceRuns.sourceId, 'uqn')),
  ).toMatchObject([
    {
      trigger: 'manual',
      mode: 'silent',
      outcome: 'succeeded',
      scheduledSlot: morning,
    },
  ]);
  expect(await db.select().from(sourceFetchRequests)).toMatchObject([
    { state: 'succeeded' },
  ]);
  expect((await job()).sources.uqn).toBe('completed');
});

it('recovers a claimed request after PostgreSQL ends the lock holder', async () => {
  await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'uqn', mode: 'normal', queuedAt: morning });
  const entered = Promise.withResolvers<undefined>();
  const owner = job({
    getForSource: (source, signal) =>
      source === 'uqn'
        ? async () => {
            entered.resolve(undefined);
            await new Promise<void>((resolve) => {
              signal.addEventListener(
                'abort',
                () => {
                  resolve();
                },
                { once: true },
              );
            });
            throw new Error('Lock connection lost');
          }
        : getter(source, signal),
  });
  await entered.promise;
  const killed = await getPool(testDatabaseUrl).query<{ terminated: boolean }>(
    'select pg_terminate_backend(pid) as terminated from pg_locks where locktype = $1 and classid = $2 and objid = $3 and database = (select oid from pg_database where datname = current_database())',
    ['advisory', 71002, 1],
  );
  expect(killed.rows).toEqual([{ terminated: true }]);
  expect((await owner).sources.uqn).toBe('failed');
  expect((await job()).ok).toBe(true);
  expect(
    (
      await db.select().from(sourceRuns).where(eq(sourceRuns.sourceId, 'uqn'))
    ).sort((a, b) => a.attempt - b.attempt),
  ).toMatchObject([
    { attempt: 1, outcome: 'interrupted' },
    { attempt: 2, outcome: 'succeeded' },
  ]);
  expect(await db.select().from(sourceFetchRequests)).toMatchObject([
    { state: 'succeeded' },
  ]);
});
