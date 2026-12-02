import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { readShellEnv } from '../server/env/schema';
import { logger, safeFailure } from '../server/logging';
import { migrationsFolder } from './release-schema';

async function migrateDatabase() {
  const { databaseUrl } = readShellEnv(process.env);
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    await client.query('select pg_advisory_lock(71001)');
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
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
