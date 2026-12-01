import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { lockDeliveryWrites } from '../../src/modules/reminders/gate';
import { installSourceDatabaseHooks, sourceDb } from './helpers/source-db';

installSourceDatabaseHooks();

it('enforces delivery identity and retains historical rows', async () => {
  await sourceDb.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    const tables = await tx.execute(sql`
      select count(*)::int as total from information_schema.tables
      where table_schema = 'public' and table_name in
      ('reminder_deliveries', 'reminder_fetch_batches', 'change_deliveries',
       'push_subscriptions', 'delivery_attempts', 'dispatch_runs')
    `);
    expect(tables.rows[0]?.total).toBe(6);
    await tx.execute(
      sql`insert into users(id, name, email) values ('schema-t004', 'Fixture', 'schema@example.test')`,
    );
    const row = sql`insert into reminder_deliveries
      (event_id, schedule_version, lead_days, user_id, channel, target_day, due_at, expires_at, next_attempt_at)
      values ('removed-event', 2, 3, 'schema-t004', 'email', '2026-12-01', now(), now() + interval '1 hour', now())`;
    await tx.execute(row);
    await expect(
      tx.transaction((nested) => nested.execute(row)),
    ).rejects.toThrow();
    await tx.execute(sql`delete from users where id = 'schema-t004'`);
    const deliveries = await tx.execute(
      sql`select id from reminder_deliveries where user_id = 'schema-t004'`,
    );
    expect(deliveries.rows).toHaveLength(0);
  });
});
