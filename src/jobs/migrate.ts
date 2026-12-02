import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { closeDb, getPool } from '../server/db/client';
import { readShellEnv } from '../server/env/schema';
import { logger, safeFailure } from '../server/logging';
import { migrationsFolder } from './release-schema';

async function migrateDatabase() {
  const { databaseUrl } = readShellEnv(process.env);
  try {
    const client = await getPool(databaseUrl).connect();
    try {
      await client.query('select pg_advisory_lock(71001)');
      await migrate(drizzle(client), { migrationsFolder });
    } finally {
      // A dedicated process owns this session. Closing it releases the lock
      // after both successful and failed migration attempts.
      client.release(true);
    }
  } finally {
    await closeDb(databaseUrl);
  }
}

void migrateDatabase().then(
  () => {
    logger.info({ event: 'migrations.succeeded' }, 'Migrations complete');
  },
  (error: unknown) => {
    process.exitCode = 1;
    logger.error(
      { event: 'migrations.failed', ...safeFailure(error) },
      'Migrations failed',
    );
  },
);
