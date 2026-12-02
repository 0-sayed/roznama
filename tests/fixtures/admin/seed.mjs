import { rm, writeFile } from 'node:fs/promises';
import { and, eq, like, notExists } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import {
  dispatchRuns,
  sourceFetchRequests,
  sourceRuns,
  sources,
} from '../../../src/server/db/schema.ts';

export async function seedAdminState(database, backupStatus, state) {
  if (!['healthy', 'incident', 'unavailable'].includes(state))
    throw new Error('Invalid fixture state');
  const now = new Date();
  const pool = new Pool({ connectionString: database });
  const db = drizzle(pool);
  const dispatchId = 'ac671514-fb0e-4d71-921e-e5084ec40570';
  try {
    await db
      .delete(sourceFetchRequests)
      .where(
        and(
          eq(sourceFetchRequests.state, 'pending'),
          notExists(
            db
              .select({ id: sourceRuns.id })
              .from(sourceRuns)
              .where(eq(sourceRuns.requestId, sourceFetchRequests.id)),
          ),
        ),
      );
    await db
      .delete(sourceRuns)
      .where(like(sourceRuns.runKey, 'fixture-admin-%'));
    await db.delete(dispatchRuns).where(eq(dispatchRuns.id, dispatchId));
    if (state === 'unavailable') {
      await db.update(sources).set({ blockedUntil: null });
      await rm(backupStatus, { force: true });
      return;
    }

    const healthy = state === 'healthy';
    const cutoff = now.getTime() - 60 * 60_000;
    const day = new Date(cutoff + 3 * 60 * 60_000).toISOString().slice(0, 10);
    const morning = Date.parse(day + 'T07:30:00+03:00');
    const evening = Date.parse(day + 'T17:30:00+03:00');
    const slot = new Date(
      cutoff >= evening
        ? evening
        : cutoff >= morning
          ? morning
          : evening - 24 * 60 * 60_000,
    );
    const startedAt = new Date(now.getTime() + 1000);
    const prior = new Date(now.getTime() - 48 * 60 * 60_000);
    await db.update(sources).set({
      lastSuccessAt: healthy ? now : prior,
      blockedUntil: healthy ? null : new Date(now.getTime() + 3_600_000),
    });
    for (const sourceId of ['uqn', 'istitlaa']) {
      await db
        .insert(sourceRuns)
        .values({
          sourceId,
          startedAt,
          finishedAt: startedAt,
          runKey: 'fixture-admin-' + now.toISOString() + '-' + state,
          scheduledSlot: healthy ? slot : null,
          trigger: 'scheduled',
          mode: 'normal',
          attempt: 1,
          outcome: healthy ? 'succeeded' : 'incomplete',
          issue: healthy ? null : sourceId === 'uqn' ? 'partial' : 'malformed',
          warnings: healthy
            ? []
            : ['unknown_taxonomy', 'unknown_effect', 'invalid_date'],
        })
        .onConflictDoNothing();
    }
    await db.insert(dispatchRuns).values({
      id: dispatchId,
      startedAt: healthy ? now : prior,
      completedAt: healthy ? now : prior,
      outcome: healthy ? 'succeeded' : 'failed',
    });
    await writeFile(
      backupStatus,
      JSON.stringify({
        version: 1,
        lastAttemptAt: now.toISOString(),
        lastSuccessAt: (healthy ? now : prior).toISOString(),
        outcome: healthy ? 'succeeded' : 'failed',
        failure: healthy ? null : 'copy',
      }),
      { mode: 0o600 },
    );
  } finally {
    await pool.end();
  }
}
