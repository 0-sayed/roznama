import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import type { Pool, PoolClient } from 'pg';
import type { getDb } from '../../server/db/client';

export type Transaction = Parameters<
  Parameters<ReturnType<typeof getDb>['transaction']>[0]
>[0];
const namespace = 1412444212;
const key = 1;

async function acquire(tryLock: () => Promise<boolean>) {
  const deadline = performance.now() + 12_000;
  do {
    if (await tryLock()) return;
    await delay(30);
  } while (performance.now() < deadline);
  throw new Error('Delivery gate unavailable');
}

export async function lockDeliveryWrites(tx: Transaction): Promise<void> {
  const { rows } = await tx.execute<{ timeout: string }>(
    sql`select current_setting('lock_timeout') as timeout`,
  );
  const previous = rows[0]?.timeout ?? '0';
  await tx.execute(sql`select set_config('lock_timeout', '12000', true)`);
  await tx.execute(sql`select pg_advisory_xact_lock(${namespace}, ${key})`);
  await tx.execute(sql`select set_config('lock_timeout', ${previous}, true)`);
}

export async function withDeliveryGate<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const gate = { locked: false };
  let discard = false;
  const onError = () => {
    discard = true;
  };
  client.on('error', onError);
  try {
    await acquire(async () => {
      const result = await client.query<{ locked: boolean }>(
        'select pg_try_advisory_lock($1, $2) as locked',
        [namespace, key],
      );
      gate.locked = result.rows[0]?.locked === true;
      return gate.locked;
    });
    return await work(client);
  } catch (error) {
    // Work may leave an open transaction if its rollback failed.
    discard = true;
    throw error;
  } finally {
    try {
      if (gate.locked && !discard) {
        const result = await client.query<{ unlocked: boolean }>(
          'select pg_advisory_unlock($1, $2) as unlocked',
          [namespace, key],
        );
        discard = result.rows[0]?.unlocked !== true;
      }
    } catch {
      discard = true;
    } finally {
      client.removeListener('error', onError);
      client.release(discard);
    }
  }
}
