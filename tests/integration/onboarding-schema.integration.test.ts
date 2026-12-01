import { afterAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { closeDb, getPool } from '../../src/server/db/client';
import { migrateOnboardingDb, testDatabaseUrl } from './helpers/onboarding-db';

afterAll(() => closeDb(testDatabaseUrl));

it('migrates the dedicated DB and enforces account-owned preferences', async () => {
  const pool = getPool(testDatabaseUrl);
  const identity = await pool.query('select current_database() as name');
  expect(identity.rows[0]?.name).toBe('roznama_test');

  await migrateOnboardingDb();
  await migrateOnboardingDb();
  const tables = await pool.query(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  expect(tables.rows.map((row) => row.tablename)).toEqual(
    expect.arrayContaining([
      'users',
      'sessions',
      'accounts',
      'verification',
      'preferences',
      'onboarding_drafts',
      'otp_request_limits',
    ]),
  );

  const id = randomUUID();
  const missing = randomUUID();
  const email = id + '@example.test';
  try {
    await pool.query(
      'insert into users (id, name, email) values ($1, $2, $3)',
      [id, 'Fixture', email],
    );
    await expect(
      pool.query('insert into preferences (user_id, choices) values ($1, $2)', [
        missing,
        '{}',
      ]),
    ).rejects.toMatchObject({ code: '23503' });
    const stored = await pool.query(
      'insert into preferences (user_id, choices) values ($1, $2) returning channel',
      [id, '{}'],
    );
    expect(stored.rows[0]?.channel).toBe('off');
    await expect(
      pool.query('insert into preferences (user_id, choices) values ($1, $2)', [
        id,
        '{}',
      ]),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(
      pool.query(
        "update preferences set channel = 'invalid' where user_id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  } finally {
    await pool.query('delete from users where id = $1', [id]);
  }
});
