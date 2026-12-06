import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, it, vi } from 'vitest';
import { createPortalGet, PortalFailure } from '../../src/modules/sources/http';
import {
  readSourceHealth,
  runSourceFetches,
} from '../../src/modules/sources/runner';
import type { PortalGet, SourceId } from '../../src/modules/sources/types';
import { getPool } from '../../src/server/db/client';
import * as schema from '../../src/server/db/schema';
import { portalFixtureFetch } from '../fixtures/sources/transport.mjs';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

const {
  events,
  sourceChanges,
  sourceFetchRequests,
  sourceItems,
  sourceRuns,
  sources,
} = schema;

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
    getForSource: (source, signal) => getter(source, signal),
    log,
    ...options,
  });
}

it('claim-only never traverses an unclaimed source at a due slot', async () => {
  const get = vi.fn((source: SourceId, signal: AbortSignal) =>
    getter(source, signal),
  );
  const result = await job({ intent: 'claim-only', getForSource: get });
  expect(result.ok).toBe(true);
  expect(get).not.toHaveBeenCalled();
  expect(await db.select().from(sourceRuns)).toEqual([]);
});

it.each(['normal', 'silent'] as const)(
  'claim-only consumes one %s request once and leaves the other source alone',
  async (mode) => {
    await db.insert(sourceFetchRequests).values({ sourceId: 'uqn', mode });
    const get = vi.fn((source: SourceId, signal: AbortSignal) =>
      getter(source, signal),
    );
    await Promise.all([
      job({ intent: 'claim-only', getForSource: get }),
      job({ intent: 'claim-only', getForSource: get }),
    ]);
    expect(get.mock.calls.map(([source]) => source)).toEqual(['uqn']);
    expect(await db.select().from(sourceFetchRequests)).toMatchObject([
      { state: 'succeeded', mode },
    ]);
    expect(await db.select().from(sourceRuns)).toMatchObject([
      { sourceId: 'uqn', trigger: 'manual', mode: 'silent' },
    ]);
  },
);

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

it('does not count the next slot as covered by a manual run that started before it', async () => {
  expect((await job()).ok).toBe(true);
  await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'uqn', mode: 'normal' });
  const entered = Promise.withResolvers<undefined>();
  const proceed = Promise.withResolvers<undefined>();
  const owner = job({
    now: () => new Date(evening.getTime() - 60_000),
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
    expect((await job()).sources.uqn).toBe('completed');
    const overlap = await job({ now: () => evening });
    expect(overlap).toMatchObject({
      ok: false,
      sources: { uqn: 'locked', istitlaa: 'succeeded' },
    });
  } finally {
    proceed.resolve(undefined);
    await owner;
  }
  expect(await job({ now: () => evening })).toMatchObject({
    ok: true,
    sources: { uqn: 'succeeded', istitlaa: 'completed' },
  });
});

it('reads last success, current slot coverage and last run together in one statement', async () => {
  await job();
  const logQuery = vi.fn();
  const observedDb = drizzle(getPool(testDatabaseUrl), {
    schema,
    logger: { logQuery },
  });
  const health = await readSourceHealth(
    observedDb,
    new Date(morning.getTime() + 3_600_000),
  );
  expect(health).toHaveLength(2);
  for (const source of health) {
    expect(source).toMatchObject({
      schedule: 'on_time',
      scheduledSlot: morning,
      lastSuccessAt: morning,
      lastRun: { sourceId: source.source, outcome: 'succeeded' },
      stale: false,
    });
  }
  expect(logQuery).toHaveBeenCalledTimes(1);
});

it('resumes the next UQN audit past missing pages without rewriting their retained items', async () => {
  await job();
  const [item] = await db
    .select()
    .from(sourceItems)
    .where(eq(sourceItems.sourceId, 'uqn'));
  if (!item) throw Error('Missing the initial UQN fixture');
  const stored = { ...item, id: undefined };
  await db.insert(sourceItems).values(
    ['4002397', '4002398', '4002399'].map((id) => ({
      ...stored,
      externalId: id,
      officialUrl: stored.officialUrl.replace(stored.externalId, id),
    })),
  );
  const firstAudit = vi.fn();
  const getForSource = (source: SourceId, signal: AbortSignal): PortalGet => {
    const get = getter(source, signal);
    return (url, validators) => {
      if (
        source === 'uqn' &&
        url.pathname.includes('/decisions-and-regulations/')
      ) {
        const id = url.pathname.split('/').at(-1);
        firstAudit(id);
        if (id?.startsWith('40023'))
          return Promise.reject(
            new PortalFailure('http_error', undefined, 404),
          );
      }
      return get(url, validators);
    };
  };
  expect((await job({ now: () => evening, getForSource })).ok).toBe(true);
  expect(firstAudit.mock.calls).toEqual([['4002397'], ['4002398']]);
  firstAudit.mockClear();
  const nextMorning = new Date('2026-12-13T07:30:00+03:00');
  expect((await job({ now: () => nextMorning, getForSource })).ok).toBe(true);
  expect(firstAudit.mock.calls).toEqual([['4002399'], [stored.externalId]]);
  expect(
    (
      await db
        .select()
        .from(sourceItems)
        .where(eq(sourceItems.externalId, '4002397'))
    )[0],
  ).toMatchObject({
    officialUrl: stored.officialUrl.replace(stored.externalId, '4002397'),
    lastObservedAt: morning,
  });
});

it('commits new publications across runs while a stale UQN detail keeps returning 500', async () => {
  expect((await job()).ok).toBe(true);
  const [item] = await db
    .select()
    .from(sourceItems)
    .where(eq(sourceItems.sourceId, 'uqn'));
  if (item?.evidence.source !== 'uqn') throw Error('Missing UQN fixture');
  const staleId = '4002490';
  const detailPath = '/decisions-and-regulations/';
  await db.insert(sourceItems).values({
    ...item,
    id: undefined,
    externalId: staleId,
    officialUrl: 'https://www.uqn.gov.sa' + detailPath + staleId,
    evidence: { ...item.evidence, detailParserVersion: 1 },
  });
  const warn = vi.fn();
  for (const [now, freshId] of [
    [evening, '4002492'],
    [new Date('2026-12-13T07:30:00+03:00'), '4002493'],
  ] as const) {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === detailPath + staleId)
        return new Response(null, { status: 500 });
      if (url.pathname === detailPath + freshId) {
        url.pathname = detailPath + item.externalId;
        return portalFixtureFetch(url, init);
      }
      const response = await portalFixtureFetch(input, init);
      if (url.pathname !== '/rssFeed/21') return response;
      const body = await response.text();
      const entry = /<item>[\s\S]*?<\/item>/.exec(body)?.[0];
      if (!entry) throw Error('Missing RSS entry');
      return new Response(
        body.replace(entry, entry.replaceAll(item.externalId, freshId) + entry),
      );
    });
    expect(
      (
        await job({
          now: () => now,
          getForSource: (source, signal) =>
            getter(source, signal, source === 'uqn' ? fetch : undefined),
          log: { ...log, warn },
        })
      ).sources.uqn,
    ).toBe('succeeded');
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ warning: 'stale_detail_skipped' }),
      'Source evidence warning',
    );
    warn.mockClear();
    expect(
      await db
        .select()
        .from(sourceItems)
        .where(eq(sourceItems.externalId, freshId)),
    ).toMatchObject([
      { evidence: { detailParserVersion: 2 }, lastObservedAt: now },
    ]);
  }
  expect(
    await db
      .select()
      .from(sourceItems)
      .where(eq(sourceItems.externalId, staleId)),
  ).toMatchObject([
    { evidence: { detailParserVersion: 1 }, lastObservedAt: morning },
  ]);
});

it('commits an observed old closed row when its last stored schedule is active', async () => {
  const beforeClosure: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const status = url.searchParams.get('projStatus');
    if (status === '1')
      return Response.json({ projects: [], TotalSearchResults: 0 });
    const response = await portalFixtureFetch(input, init);
    if (status !== '2,3,5') return response;
    return new Response(
      (await response.text()).replace('fixture-6', 'fixture-7'),
    );
  };
  expect(
    (
      await job({
        getForSource: (source, signal) =>
          source === 'istitlaa'
            ? getter(source, signal, beforeClosure)
            : getter(source, signal),
      })
    ).ok,
  ).toBe(true);
  const [tracked] = await db
    .select()
    .from(sourceItems)
    .where(eq(sourceItems.externalId, 'fixture-7'));
  if (!tracked) throw Error('Missing the tracked consultation fixture');
  const closeId = tracked.id + ':consultation_close';
  const readClose = () =>
    db.select().from(events).where(eq(events.id, closeId));
  expect(await readClose()).toMatchObject([{ schedulable: true }]);
  const laterSlot = new Date('2027-02-01T07:30:00+03:00');
  expect((await job({ now: () => laterSlot })).ok).toBe(true);
  expect(await readClose()).toMatchObject([
    {
      schedulable: false,
      eventDate: '2026-12-09',
      scheduleVersion: 2,
    },
  ]);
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

it.each([
  { offset: -1000, scheduledRuns: 1, outcome: 'succeeded' },
  { offset: 0, scheduledRuns: 0, outcome: 'completed' },
] as const)(
  'fills the slot exactly once when a manual run starts $offset ms from its start',
  async ({ offset, scheduledRuns, outcome }) => {
    const claimedAt = new Date(morning.getTime() + offset);
    await db
      .insert(sourceFetchRequests)
      .values({ sourceId: 'uqn', mode: 'normal', queuedAt: claimedAt });
    const entered = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();
    const manual = job({
      intent: 'claim-only',
      now: () => claimedAt,
      getForSource(source, signal) {
        const get = getter(source, signal);
        return async (url, validators) => {
          entered.resolve(undefined);
          await release.promise;
          return get(url, validators);
        };
      },
    });
    await entered.promise;
    const rss = vi.fn();
    // Advance the lock clock beyond the former wait budget while the
    // manual traversal is still active, without slowing the suite by a minute.
    const lockClock = vi.spyOn(performance, 'now');
    lockClock.mockReturnValueOnce(0).mockReturnValue(61_000);
    const scheduled = job({
      intent: 'scheduled',
      getForSource(source, signal) {
        const get = getter(source, signal);
        return (url, validators) => {
          if (source === 'uqn' && url.pathname === '/rssFeed/21') rss();
          return get(url, validators);
        };
      },
    });
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    } finally {
      release.resolve(undefined);
      lockClock.mockRestore();
    }
    expect((await manual).ok).toBe(true);
    expect((await scheduled).sources.uqn).toBe(outcome);
    expect(rss).toHaveBeenCalledTimes(scheduledRuns);
    expect(
      (await db.select().from(sourceRuns).where(eq(sourceRuns.sourceId, 'uqn')))
        .filter((run) => run.outcome === 'succeeded')
        .filter((run) => run.scheduledSlot?.getTime() === morning.getTime()),
    ).toHaveLength(1);
  },
);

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

it('persists pacing across two independent portal clients for the same source', async () => {
  const started: number[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(() => {
    started.push(Date.now());
    return Promise.resolve(new Response(null, { status: 403 }));
  });
  for (const now of [morning, evening]) {
    await db
      .update(sources)
      .set({ blockedUntil: null })
      .where(eq(sources.id, 'uqn'));
    const result = await job({
      intent: 'scheduled',
      now: () => now,
      getForSource(source, signal, pacing) {
        return source === 'uqn'
          ? createPortalGet(source, {
              userAgent: 'Roznama pacing fixture',
              signal,
              fetch,
              pacing,
            })
          : getter(source, signal);
      },
    });
    expect(result.sources.uqn).toBe('incomplete');
  }
  expect(fetch).toHaveBeenCalledTimes(2);
  expect((started[1] ?? 0) - (started[0] ?? 0)).toBeGreaterThanOrEqual(1000);
  const [source] = await db.select().from(sources).where(eq(sources.id, 'uqn'));
  expect(source?.lastRequestAt?.getTime()).toBeGreaterThanOrEqual(
    started[1] ?? 0,
  );
});
