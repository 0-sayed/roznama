import { eq } from 'drizzle-orm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readAdminDiagnostics } from '../../src/modules/admin/diagnostics';
import {
  sourceFetchRequests,
  sourceRuns,
  sources,
} from '../../src/server/db/schema';
import { seedAdminState } from '../fixtures/admin/seed.mjs';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();

it('keeps prior source success and only exposes allowlisted diagnostic fields', async () => {
  const now = new Date('2026-12-12T18:35:00+03:00');
  const lastSuccessAt = new Date('2026-12-11T17:30:00+03:00');
  const startedAt = new Date('2026-12-12T17:30:00+03:00');
  await db.update(sources).set({ lastSuccessAt }).where(eq(sources.id, 'uqn'));
  await db.insert(sourceRuns).values([
    {
      sourceId: 'uqn',
      mode: 'normal',
      trigger: 'scheduled',
      runKey: 'private sentinel',
      attempt: 1,
      startedAt,
      outcome: 'incomplete',
      issue: 'partial',
      warnings: ['unknown_effect', 'unknown_taxonomy'],
    },
    {
      sourceId: 'istitlaa',
      mode: 'normal',
      trigger: 'scheduled',
      runKey: 'private sentinel 2',
      attempt: 1,
      startedAt,
      outcome: 'failed',
      issue: 'malformed',
      warnings: ['invalid_date'],
    },
  ]);
  await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'uqn', mode: 'silent', queuedAt: startedAt });
  const result = await readAdminDiagnostics(db, now);
  expect(result.sources).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        source: 'uqn',
        lastSuccessAt,
        lastAttemptAt: startedAt,
        issue: 'partial',
        warnings: ['unknown_taxonomy', 'unknown_effect'],
        stale: true,
        schedule: 'missed',
      }),
      expect.objectContaining({
        source: 'istitlaa',
        issue: 'malformed',
        warnings: ['invalid_date'],
      }),
    ]),
  );
  expect(result.manual).toEqual({ overdue: 1, oldestAt: startedAt });
  expect(result.dispatch).toMatchObject({
    missed: true,
    failed: 0,
    expired: 0,
    unknown: 0,
  });
  expect(JSON.stringify(result)).not.toContain('private sentinel');
});

it('keeps referenced manual requests when resetting the admin fixture', async () => {
  const morning = new Date('2026-12-12T07:30:00+03:00');
  const [request] = await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'uqn', mode: 'normal', state: 'claimed' })
    .returning();
  if (!request) throw new Error('Missing fixture request');
  await db.insert(sourceRuns).values({
    sourceId: 'uqn',
    requestId: request.id,
    runKey: 'referenced-admin-request',
    startedAt: morning,
    trigger: 'manual',
    mode: 'normal',
    attempt: 1,
    outcome: 'running',
  });
  await db
    .insert(sourceFetchRequests)
    .values({ sourceId: 'istitlaa', mode: 'normal' });
  await expect(db.delete(sourceFetchRequests)).rejects.toThrow();
  const directory = await mkdtemp(join(tmpdir(), 'roznama-admin-seed-'));
  try {
    await seedAdminState(
      testDatabaseUrl,
      join(directory, 'status.json'),
      'unavailable',
    );
    expect(await db.select().from(sourceFetchRequests)).toMatchObject([
      { sourceId: 'uqn', state: 'claimed' },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
