import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../src/modules/preferences/writes';
import {
  planClosedBatches,
  withReminderFetchBatch,
} from '../../src/modules/reminders/batches';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import { getPool } from '../../src/server/db/client';
import {
  changeDeliveries,
  sourceChanges,
  sourceRuns,
  users,
} from '../../src/server/db/schema';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

it('waits for the fetch to close and bundles two committed sources only once', async () => {
  const now = new Date('2026-12-01T06:00:00Z');
  const id = randomUUID();
  const fixture = await seedCalendar(sourceDb, {
    today: '2026-12-01',
    now,
    scenario: 'populated',
  });
  const publication = requiredFixture(fixture.records.todayB);
  const closing = requiredFixture(fixture.records.sectorClose);
  const plan = () =>
    sourceDb.transaction(async (tx) => {
      await lockDeliveryWrites(tx);
      return planClosedBatches(tx, now);
    });
  try {
    await sourceDb
      .insert(users)
      .values({ id, name: 'Fixture', email: id + '@example.test' });
    await sourceDb.transaction(async (tx) => {
      await writeReminderChoices(
        tx,
        id,
        {
          ...defaultChoices(),
          gazette: { mode: 'all', ids: [] },
          consultation: { mode: 'all', ids: [] },
        },
        now,
      );
      await writeReminderChannel(tx, id, 'email', now);
    });
    const batchId = await withReminderFetchBatch(
      getPool(testDatabaseUrl),
      () => now,
      async (batchId) => {
        for (const fact of [
          {
            sourceId: 'uqn',
            kind: 'publication_new',
            eventId: publication.id,
            version: 1,
            newDate: publication.day,
          },
          {
            sourceId: 'istitlaa',
            kind: 'closing_changed',
            eventId: closing.id,
            version: 1,
            newDate: closing.day,
          },
        ] as const) {
          const [run] = await sourceDb
            .insert(sourceRuns)
            .values({
              sourceId: fact.sourceId,
              runKey: randomUUID(),
              attempt: 1,
              trigger: 'manual',
              mode: 'normal',
              outcome: 'succeeded',
              startedAt: now,
              finishedAt: now,
              reminderBatchId: batchId,
            })
            .returning({ id: sourceRuns.id });
          if (!run) throw new Error('Missing fixture run');
          await sourceDb.insert(sourceChanges).values({
            runId: run.id,
            itemId: fact.eventId.slice(0, fact.eventId.indexOf(':')),
            eventId: fact.eventId,
            kind: fact.kind,
            factKey: fact.kind,
            version: fact.version,
            newDate: fact.newDate,
            observedAt: now,
            silent: false,
            immediateEligible: true,
          });
          expect(await plan()).toBe(0);
        }
        return batchId;
      },
    );
    expect(await plan()).toBe(1);
    expect(await plan()).toBe(0);
    const [delivery] = await sourceDb
      .select()
      .from(changeDeliveries)
      .where(eq(changeDeliveries.userId, id));
    expect(delivery).toMatchObject({
      batchId,
      eventId: closing.id,
      channel: 'email',
    });
    expect(delivery?.sourceChangeIds).toHaveLength(2);
  } finally {
    await sourceDb.delete(users).where(eq(users.id, id));
    await fixture.cleanup();
  }
});
