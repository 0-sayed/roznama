import { sql } from 'drizzle-orm';
import { afterAll, expect, it, vi } from 'vitest';
import { GET } from '../../src/app/api/health/route';
import { closeDb, getDb, getPool, probeDb } from '../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../src/server/db/test-safety';

vi.mock('@/server/db/client', () => import('../../src/server/db/client'));
vi.mock('@/server/logging', () => import('../../src/server/logging'));
vi.mock('@/server/env/next', async () => {
  const { readShellEnv } = await import('../../src/server/env/schema');
  return { getServerEnv: () => readShellEnv(process.env) };
});

const databaseUrl = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
afterAll(() => closeDb(databaseUrl));

it('reports the image revision with a live database probe', async () => {
  const revision = '1'.repeat(40);
  vi.stubEnv('DATABASE_URL', databaseUrl);
  vi.stubEnv('ROZNAMA_REVISION', revision);
  try {
    const response = await GET(new Request('http://127.0.0.1/api/health'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      database: 'ready',
      revision,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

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
