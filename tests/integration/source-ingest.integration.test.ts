import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { getPool } from '../../src/server/db/client';
import {
  events,
  sourceChanges,
  sourceItems,
  sourceRuns,
  sources,
} from '../../src/server/db/schema';
import type { PoolClient } from 'pg';
import {
  commitCompleteSnapshot,
  finishIncompleteRun,
} from '../../src/modules/sources/ingest';
import type {
  ConsultationObservation,
  SourceObservation,
  UqnObservation,
} from '../../src/modules/sources/types';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

const article: UqnObservation = {
  source: 'uqn',
  externalId: '4002491',
  title: 'قرار تجريبي',
  officialUrl: 'https://www.uqn.gov.sa/decisions-and-regulations/4002491',
  taxonomyId: 'rules-and-regulations',
  entity: null,
  publication: '2026-11-27',
  publicationRaw: {
    rss: 'Fri, 27 Nov 2026 00:10:00 +0300',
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
    state: 'verified',
    date: '2027-05-26',
    clause: '  يعمل بعد ١٨٠ يوماً  ',
    portalDateRaw: '26-05-2027 15:00',
    reason: null,
  },
};
const consultation: ConsultationObservation = {
  source: 'istitlaa',
  externalId: 'fixture-1',
  title: 'استطلاع',
  officialUrl: 'https://istitlaa.scbc.gov.sa/ar/Pages/test.aspx',
  taxonomyId: '1',
  entity: null,
  opening: '2026-11-09',
  closing: '2027-01-08',
  state: 'active',
  portalStatus: 'Valid',
  allowComment: true,
  hasResults: false,
  datesRaw: {
    startAr: '٢٩/٠٥/١٤٤٨',
    endAr: '30/07/1448',
    startEn: '09/11/2026',
    endEn: '08/01/2027',
  },
};

const now = new Date('2026-12-01T09:00:00+03:00');
const later = new Date('2026-12-02T09:00:00+03:00');
async function run(
  sourceId: SourceObservation['source'],
  mode: 'normal' | 'silent' = 'normal',
) {
  const [row] = await db
    .insert(sourceRuns)
    .values({
      sourceId,
      runKey: randomUUID(),
      attempt: 1,
      trigger: 'scheduled',
      mode,
      outcome: 'running',
      startedAt: now,
    })
    .returning();
  if (!row) throw new Error('Expected test source run');
  return row;
}
const snapshot = (...items: SourceObservation[]) => ({
  complete: true as const,
  items,
  warnings: [],
  coverage: {},
});

async function withClient<T>(action: (client: PoolClient) => Promise<T>) {
  const client = await getPool(testDatabaseUrl).connect();
  try {
    return await action(client);
  } finally {
    client.release();
  }
}

it('commits verified dates and preserves freshness on replay and incomplete runs', async () => {
  const first = await run('uqn', 'silent');
  await withClient(async (client) => {
    const counts = await commitCompleteSnapshot(
      client,
      first,
      snapshot(article),
      now,
    );
    expect(counts).toEqual({ items: 1, events: 2, changes: 2 });
    expect(
      await commitCompleteSnapshot(client, first, snapshot(article), later),
    ).toEqual(counts);
    const failed = await run('uqn');
    await finishIncompleteRun(
      client,
      failed,
      { complete: false, reason: 'partial', warnings: [] },
      later,
    );
  });
  expect(await db.select().from(events)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        type: 'publication',
        eventDate: '2026-11-27',
        scheduleVersion: 1,
      }),
      expect.objectContaining({
        type: 'effective',
        eventDate: '2027-05-26',
        scheduleVersion: 1,
      }),
    ]),
  );
  expect(
    (await db.select().from(sourceChanges)).every(
      ({ silent, immediateEligible }) => silent && !immediateEligible,
    ),
  ).toBe(true);
  expect(
    (await db.select().from(sources).where(eq(sources.id, 'uqn')))[0]
      ?.lastSuccessAt,
  ).toEqual(now);
  expect(await db.select().from(sourceRuns)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ outcome: 'incomplete', issue: 'partial' }),
    ]),
  );
});

it('withdraws a disagreeing effective date and restores the same identity at a new version', async () => {
  await withClient(async (client) => {
    await commitCompleteSnapshot(
      client,
      await run('uqn'),
      snapshot(article),
      now,
    );
    const before = (
      await db.select().from(events).where(eq(events.type, 'effective'))
    )[0];
    if (!before) throw new Error('Expected a verified effect event');
    const conflict: UqnObservation = {
      ...article,
      effect: {
        ...article.effect,
        state: 'unknown',
        date: null,
        reason: 'disagreement',
        portalDateRaw: '27-05-2027 15:00',
      },
    };
    await commitCompleteSnapshot(
      client,
      await run('uqn'),
      { ...snapshot(conflict), warnings: ['unknown_effect'] },
      later,
    );
    expect(await db.select().from(events)).toMatchObject([
      { type: 'publication', scheduleVersion: 1 },
    ]);
    expect(await db.select().from(sourceItems)).toMatchObject([
      {
        evidence: {
          effect: {
            clause: article.effect.clause,
            portalDateRaw: '27-05-2027 15:00',
            state: 'unknown',
          },
        },
      },
    ]);
    await commitCompleteSnapshot(
      client,
      await run('uqn'),
      snapshot(article),
      later,
    );
    expect(
      await db.select().from(events).where(eq(events.type, 'effective')),
    ).toMatchObject([{ id: before.id, scheduleVersion: 3 }]);
    expect(
      await db
        .select()
        .from(sourceChanges)
        .where(eq(sourceChanges.eventId, before.id)),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          oldDate: '2027-05-26',
          newDate: null,
          version: 2,
          kind: 'effective_withdrawn',
        }),
        expect.objectContaining({
          oldDate: null,
          newDate: '2027-05-26',
          version: 3,
          kind: 'effective_verified',
        }),
      ]),
    );
  });
});

it('records closing changes, early closure and reopening with a single version bump per schedule', async () => {
  const extended = { ...consultation, closing: '2027-01-09' };
  await withClient(async (client) => {
    await commitCompleteSnapshot(
      client,
      await run('istitlaa'),
      snapshot(consultation),
      now,
    );
    await commitCompleteSnapshot(
      client,
      await run('istitlaa'),
      {
        ...snapshot({ ...extended, state: 'closed', allowComment: false }),
        closedObservedDays: new Map([[extended.externalId, '2027-01-07']]),
      },
      new Date('2027-01-07T21:00:00Z'),
    );
    const closing = (
      await db
        .select()
        .from(events)
        .where(eq(events.type, 'consultation_close'))
    )[0];
    if (!closing) throw new Error('Expected a consultation closing event');
    expect(closing).toMatchObject({
      eventDate: '2027-01-09',
      scheduleVersion: 2,
      schedulable: false,
    });
    expect(await db.select().from(sourceChanges)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'consultation_new',
          immediateEligible: false,
        }),
        expect.objectContaining({
          kind: 'closing_changed',
          immediateEligible: true,
          oldDate: '2027-01-08',
          newDate: '2027-01-09',
          version: 2,
        }),
        expect.objectContaining({
          kind: 'closed_early',
          immediateEligible: true,
          version: 2,
        }),
      ]),
    );
    await commitCompleteSnapshot(
      client,
      await run('istitlaa'),
      snapshot(),
      later,
    );
    expect(
      await db
        .select()
        .from(events)
        .where(eq(events.type, 'consultation_close')),
    ).toEqual([closing]);
    await commitCompleteSnapshot(
      client,
      await run('istitlaa', 'silent'),
      snapshot(extended),
      later,
    );
    expect(
      await db
        .select()
        .from(events)
        .where(eq(events.type, 'consultation_close')),
    ).toMatchObject([
      { id: closing.id, scheduleVersion: 3, schedulable: true },
    ]);
    expect(
      await db
        .select()
        .from(sourceChanges)
        .where(eq(sourceChanges.kind, 'reopened')),
    ).toMatchObject([{ version: 3, silent: true, immediateEligible: false }]);
    await commitCompleteSnapshot(
      client,
      await run('istitlaa'),
      {
        ...snapshot({ ...extended, state: 'closed' }),
        closedObservedDays: new Map([[extended.externalId, '2027-01-09']]),
      },
      new Date('2027-01-09T03:00:00Z'),
    );
    expect(
      await db
        .select()
        .from(sourceChanges)
        .where(eq(sourceChanges.kind, 'closed')),
    ).toMatchObject([{ version: 4, immediateEligible: false }]);
  });
});

it('rolls back event and revision writes when a later item fails in the same transaction', async () => {
  const next: UqnObservation = {
    ...article,
    publication: '2026-11-28',
    taxonomyId: null,
  };
  await withClient(async (client) => {
    await commitCompleteSnapshot(
      client,
      await run('uqn'),
      snapshot(article),
      now,
    );
    const first = await db.select().from(events);
    const revisionCount = (await db.select().from(sourceChanges)).length;
    await expect(
      commitCompleteSnapshot(
        client,
        await run('uqn'),
        snapshot(next, next),
        later,
      ),
    ).rejects.toThrow('Duplicate source item in snapshot');
    expect(await db.select().from(events)).toEqual(first);
    expect(await db.select().from(sourceChanges)).toHaveLength(revisionCount);
    expect(
      (await db.select().from(sources).where(eq(sources.id, 'uqn')))[0]
        ?.lastSuccessAt,
    ).toEqual(now);
    const counts = await commitCompleteSnapshot(
      client,
      await run('uqn'),
      snapshot(article),
      later,
    );
    expect(counts.changes).toBe(0);
    expect(
      (await db.select().from(sources).where(eq(sources.id, 'uqn')))[0]
        ?.lastSuccessAt,
    ).toEqual(later);
  });
});
