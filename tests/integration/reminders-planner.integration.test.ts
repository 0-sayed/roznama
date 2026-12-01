import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../src/modules/preferences/writes';
import { commitCompleteSnapshot } from '../../src/modules/sources/ingest';
import type { ConsultationObservation } from '../../src/modules/sources/types';
import { getPool } from '../../src/server/db/client';
import {
  reminderDeliveries,
  sourceChanges,
  sourceRuns,
  users,
} from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

it('atomically replaces pending work when a source date or account choice changes', async () => {
  const now = new Date('2026-12-01T05:00:00Z');
  const id = randomUUID();
  const client = await getPool(testDatabaseUrl).connect();
  const item: ConsultationObservation = {
    source: 'istitlaa',
    externalId: id,
    title: 'استطلاع',
    officialUrl: 'https://example.test/item',
    taxonomyId: '1',
    entity: null,
    opening: '2026-11-29',
    closing: '2026-12-08',
    state: 'active',
    portalStatus: 'Valid',
    allowComment: true,
    hasResults: false,
    datesRaw: { startAr: '', endAr: '', startEn: '', endEn: '' },
  };
  const revise = async (closing: string, mode: 'silent' | 'normal') => {
    const [run] = await sourceDb
      .insert(sourceRuns)
      .values({
        sourceId: item.source,
        runKey: randomUUID(),
        attempt: 1,
        trigger: 'manual',
        mode,
        outcome: 'running',
        startedAt: now,
      })
      .returning();
    if (!run) throw new Error('Missing fixture run');
    await commitCompleteSnapshot(
      client,
      run,
      {
        complete: true,
        items: [{ ...item, closing }],
        warnings: [],
        coverage: {},
      },
      now,
    );
  };
  const deliveries = () =>
    sourceDb
      .select()
      .from(reminderDeliveries)
      .where(eq(reminderDeliveries.userId, id));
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
          consultation: { mode: 'all', ids: [] },
          close: [3],
        },
        now,
      );
      await writeReminderChannel(tx, id, 'email', now);
    });
    await revise('2026-12-08', 'silent');
    expect(await deliveries()).toEqual([
      expect.objectContaining({
        scheduleVersion: 1,
        state: 'pending',
        targetDay: '2026-12-05',
      }),
    ]);
    await revise('2026-12-09', 'normal');
    await revise('2026-12-09', 'normal');
    expect(await deliveries()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scheduleVersion: 1, state: 'superseded' }),
        expect.objectContaining({
          scheduleVersion: 2,
          state: 'pending',
          dueAt: new Date('2026-12-06T06:00:00Z'),
        }),
      ]),
    );
    expect(await deliveries()).toHaveLength(2);
    expect(
      await sourceDb
        .select()
        .from(sourceChanges)
        .where(eq(sourceChanges.kind, 'closing_changed')),
    ).toEqual([
      expect.objectContaining({ oldDate: '2026-12-08', newDate: '2026-12-09' }),
    ]);
    await expect(
      sourceDb.transaction(async (tx) => {
        await writeReminderChannel(tx, id, 'off', now);
        throw new Error('fixture rollback');
      }),
    ).rejects.toThrow('fixture rollback');
    expect(
      (await deliveries()).filter((row) => row.state === 'pending'),
    ).toHaveLength(1);
    await sourceDb.transaction((tx) =>
      writeReminderChannel(tx, id, 'off', now),
    );
    expect(
      (await deliveries()).every((row) => row.state === 'superseded'),
    ).toBe(true);
    await sourceDb.transaction((tx) =>
      writeReminderChannel(tx, id, 'email', now),
    );
    expect(
      (await deliveries()).filter((row) => row.state === 'pending'),
    ).toHaveLength(1);
  } finally {
    await sourceDb.delete(users).where(eq(users.id, id));
    client.release();
  }
});
