import { readMigrationFiles } from 'drizzle-orm/migrator';
import { getPool } from '../server/db/client';

export const migrationsFolder = 'drizzle';

export async function requireReleaseSchema(databaseUrl: string) {
  const expected = readMigrationFiles({ migrationsFolder });
  const { rows } = await getPool(databaseUrl).query<{
    created_at: string;
    hash: string;
  }>('select created_at::text, hash from drizzle.__drizzle_migrations');
  const installed = new Map(
    rows.map(({ created_at, hash }) => [created_at, hash]),
  );
  if (
    !expected.length ||
    !expected.every(
      ({ folderMillis, hash }) => installed.get(String(folderMillis)) === hash,
    )
  ) {
    throw new Error('Release schema migrations are incomplete');
  }
}
