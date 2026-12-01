import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import {
  events,
  sourceChanges,
  sourceItems,
  sourceRuns,
  sources,
} from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();
const exec = promisify(execFile);
const fixtureTime = '2026-12-12T04:30:00.000Z';
const preload = new URL(
  '../fixtures/sources/fetch-preload.mjs',
  import.meta.url,
);

function command(mode: 'production' | 'development') {
  return exec('pnpm', ['job:fetch', '--silent'], {
    timeout: 35_000,
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl,
      NODE_ENV: mode,
      NODE_OPTIONS:
        mode === 'production' ? '--import=' + fileURLToPath(preload) : '',
      SOURCE_USER_AGENT: 'Roznama fixture (fixture@example.test)',
      ROZNAMA_SOURCE_FIXTURE_TIME: fixtureTime,
    },
  });
}

it(
  'runs the real silent job on fixtures and replays its slot without extra writes',
  { timeout: 42_000 },
  async () => {
    const first = await command('production');
    expect(first.stdout).toContain('source.committed');
    const before = {
      runs: await db.select().from(sourceRuns),
      sources: await db.select().from(sources),
      items: await db.select().from(sourceItems),
      events: await db.select().from(events),
      revisions: await db.select().from(sourceChanges),
    };
    expect(before.runs).toHaveLength(2);
    expect(
      before.runs.every(
        (row) =>
          row.outcome === 'succeeded' &&
          row.trigger === 'backfill' &&
          row.mode === 'silent' &&
          row.scheduledSlot === null,
      ),
    ).toBe(true);
    expect(
      before.sources.every(
        ({ lastSuccessAt }) => lastSuccessAt?.toISOString() === fixtureTime,
      ),
    ).toBe(true);
    expect(before.items).toHaveLength(8);
    expect(before.events).toHaveLength(16);
    expect(
      before.events.some(
        ({ type, eventDate }) =>
          type === 'effective' && eventDate === '2027-05-26',
      ),
    ).toBe(true);
    expect(before.revisions).toHaveLength(9);
    expect(
      before.revisions.every(
        ({ silent, immediateEligible }) => silent && !immediateEligible,
      ),
    ).toBe(true);
    const deliveryTables =
      await db.execute(sql`select to_regclass('public.reminder_deliveries') as reminders,
    to_regclass('public.change_deliveries') as changes`);
    expect(deliveryTables.rows).toEqual([{ reminders: null, changes: null }]);
    const retry = await command('production');
    expect(retry.stdout).not.toContain('source.committed');
    expect(await db.select().from(sourceRuns)).toEqual(before.runs);
    expect(await db.select().from(events)).toEqual(before.events);
    expect(await db.select().from(sourceChanges)).toEqual(before.revisions);
    expect(await db.select().from(sources)).toEqual(before.sources);
  },
);

it('rejects local commands before they can fetch a portal', async () => {
  await expect(command('development')).rejects.toMatchObject({ code: 1 });
  expect(await db.select().from(sourceRuns)).toEqual([]);
});
