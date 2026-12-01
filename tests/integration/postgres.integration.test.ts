import { sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { closeDb, getDb, getPool, probeDb } from '../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../src/server/db/test-safety';

const databaseUrl = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
afterAll(() => closeDb(databaseUrl));

it('queries the dedicated PostgreSQL database and closes the shared pool', async () => {
  const pool = getPool(databaseUrl);
  const identity = await pool.query<{ database: string }>(
    'SELECT current_database() AS database',
  );
  expect(identity.rows[0]?.database).toBe('roznama_test');
  expect(getPool(databaseUrl)).toBe(pool);
  await probeDb(databaseUrl);
  const result = await getDb(databaseUrl).execute<{ ready: number }>(
    sql`SELECT 1 AS ready`,
  );
  expect(result.rows[0]?.ready).toBe(1);
  await Promise.all([closeDb(databaseUrl), closeDb(databaseUrl)]);
  await expect(closeDb(databaseUrl)).resolves.toBeUndefined();
  console.log('Dedicated database: roznama_test.');
});
