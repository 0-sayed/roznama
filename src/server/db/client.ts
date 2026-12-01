import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { logger, safeFailure } from '../logging';

interface PoolEntry {
  pool: Pool;
  closing?: Promise<void>;
}

const globalDb = globalThis as typeof globalThis & {
  roznamaPools?: Map<string, PoolEntry>;
};
const pools = (globalDb.roznamaPools ??= new Map<string, PoolEntry>());

export function getPool(databaseUrl: string): Pool {
  const existing = pools.get(databaseUrl);
  if (existing) {
    if (existing.closing) throw new Error('Database pool is closing');
    return existing.pool;
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
  });
  pool.on('error', (error) => {
    logger.error(
      { event: 'db.pool_error', ...safeFailure(error) },
      'Idle database connection failed',
    );
  });
  pools.set(databaseUrl, { pool });
  return pool;
}

export function getDb(databaseUrl: string) {
  return drizzle(getPool(databaseUrl), { schema });
}

export async function probeDb(databaseUrl: string): Promise<void> {
  await getDb(databaseUrl).execute(sql`SELECT 1`);
}

export async function closeDb(databaseUrl: string): Promise<void> {
  const entry = pools.get(databaseUrl);
  if (!entry) return;
  entry.closing ??= entry.pool.end().finally(() => {
    pools.delete(databaseUrl);
  });
  await entry.closing;
}
