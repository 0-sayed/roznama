import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach } from 'vitest';
import type { PoolClient } from 'pg';
import { getPool } from '../../../src/server/db/client';
import {
  migrateOnboardingDb,
  onboardingDb,
  testDatabaseUrl,
} from './onboarding-db';

export { onboardingDb as sourceDb, testDatabaseUrl };

export function installSourceDatabaseHooks() {
  let client: PoolClient | undefined;
  beforeAll(migrateOnboardingDb);
  beforeEach(async () => {
    client = await getPool(testDatabaseUrl).connect();
    const deadline = Date.now() + 55_000;
    for (;;) {
      const result = await client.query<{ locked: boolean }>(
        'select pg_try_advisory_lock(71003) as locked',
      );
      if (result.rows[0]?.locked) break;
      if (Date.now() >= deadline)
        throw new Error('Timed out waiting for the source integration lock');
      await sleep(50);
    }
    await onboardingDb.transaction(async (tx) => {
      await tx.execute(sql`delete from delivery_attempts`);
      await tx.execute(sql`delete from reminder_deliveries`);
      await tx.execute(sql`delete from change_deliveries`);
      await tx.execute(sql`delete from source_changes`);
      await tx.execute(sql`delete from events`);
      await tx.execute(sql`delete from source_items`);
      await tx.execute(sql`delete from source_runs`);
      await tx.execute(sql`delete from reminder_fetch_batches`);
      await tx.execute(sql`delete from source_fetch_requests`);
      await tx.execute(sql`update sources set last_success_at = null, last_attempt_at = null, last_request_at = null,
        blocked_until = null, coverage = '{}'::jsonb`);
    });
  }, 60_000);
  afterEach(async () => {
    if (!client) return;
    try {
      await client.query('select pg_advisory_unlock(71003)');
    } finally {
      client.release();
      client = undefined;
    }
  });
}
