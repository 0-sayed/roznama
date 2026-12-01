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

function command(executable = 'pnpm', args = ['job:fetch', '--silent']) {
  return exec(executable, args, {
    timeout: 35_000,
    env: {
      ...process.env,
      TEST_DATABASE_URL: testDatabaseUrl,
      NODE_ENV: 'production',
      NODE_OPTIONS: [
        process.env.NODE_OPTIONS,
        '--import=' + fileURLToPath(preload),
      ]
        .filter(Boolean)
        .join(' '),
      SOURCE_USER_AGENT: 'Roznama fixture (fixture@example.test)',
      ROZNAMA_SOURCE_FIXTURE_TIME: fixtureTime,
    },
  });
}

it(
  'runs the real silent job on fixtures and replays its slot without extra writes',
  { timeout: 42_000 },
  async () => {
    const first = await command();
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
    const deliveryCounts = await db.execute(sql`
      select (select count(*) from reminder_deliveries)::int as reminders,
        (select count(*) from change_deliveries)::int as changes
    `);
    expect(deliveryCounts.rows).toEqual([{ reminders: 0, changes: 0 }]);
    const retry = await command();
    expect(retry.stdout).not.toContain('source.committed');
    expect(await db.select().from(sourceRuns)).toEqual(before.runs);
    expect(await db.select().from(events)).toEqual(before.events);
    expect(await db.select().from(sourceChanges)).toEqual(before.revisions);
    expect(await db.select().from(sources)).toEqual(before.sources);
  },
);

it('does not let a local TypeScript command opt into live fetching', async () => {
  await expect(
    command(process.execPath, [
      '--import',
      'tsx',
      'src/jobs/fetch.ts',
      '--live',
    ]),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining(
      'Live source fetching requires the production job bundle',
    ),
  });
  expect(await db.select().from(sourceRuns)).toEqual([]);
});

it('rejects live arguments in the local fixture command', async () => {
  await expect(command('pnpm', ['job:fetch', '--live'])).rejects.toMatchObject({
    code: 2,
  });
  expect(await db.select().from(sourceRuns)).toEqual([]);
});
