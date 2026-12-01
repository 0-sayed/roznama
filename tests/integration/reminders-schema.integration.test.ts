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
      sql`insert into users(id, name, email) values
        ('schema-t004', 'Fixture', 'schema@example.test'),
        ('schema-t004-other', 'Fixture', 'schema-other@example.test')`,
    );
    const row = sql`insert into reminder_deliveries
      (event_id, schedule_version, lead_days, user_id, channel, target_day, due_at, expires_at, next_attempt_at)
      values ('removed-event', 2, 3, 'schema-t004', 'email', '2026-12-01', now(), now() + interval '1 hour', now())`;
    await tx.execute(row);
    await tx.execute(sql`insert into reminder_deliveries
      (event_id, schedule_version, lead_days, user_id, channel, target_day, due_at, expires_at, next_attempt_at)
      select event_id, version, lead_days, owner, channel, '2026-12-01'::date, now(), now() + interval '1 hour', now()
      from (values
        ('different-event', 2, 3, 'schema-t004', 'email'),
        ('removed-event', 3, 3, 'schema-t004', 'email'),
        ('removed-event', 2, 7, 'schema-t004', 'email'),
        ('removed-event', 2, 3, 'schema-t004-other', 'email'),
        ('removed-event', 2, 3, 'schema-t004', 'push')
      ) as variations(event_id, version, lead_days, owner, channel)`);
    await expect(
      tx.transaction((nested) => nested.execute(row)),
    ).rejects.toMatchObject({
      cause: { code: '23505', constraint: 'reminder_deliveries_dedup' },
    });
    await tx.execute(
      sql`delete from users where id in ('schema-t004', 'schema-t004-other')`,
    );
    const deliveries = await tx.execute(
      sql`select id from reminder_deliveries where user_id = 'schema-t004'`,
    );
    expect(deliveries.rows).toHaveLength(0);
  });
});
