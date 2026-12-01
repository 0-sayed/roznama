import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { getDb, getPool } from '../../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety';

export const testDatabaseUrl = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);

export async function migrateOnboardingDb() {
  const client = await getPool(testDatabaseUrl).connect();
  try {
    await client.query('select pg_advisory_lock(71001)');
    try {
      await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
    } finally {
      await client.query('select pg_advisory_unlock(71001)');
    }
  } finally {
    client.release();
  }
}

export const onboardingDb = getDb(testDatabaseUrl);
