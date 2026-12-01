import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { eq, inArray, and } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eventHref } from '../../../src/modules/calendar/event-link';
import { defaultChoices } from '../../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../../src/modules/preferences/writes';
import { withReminderFetchBatch } from '../../../src/modules/reminders/batches';
import { commitCompleteSnapshot } from '../../../src/modules/sources/ingest';
import type { ConsultationObservation } from '../../../src/modules/sources/types';
import { closeDb, getDb, getPool } from '../../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety';
import {
  changeDeliveries,
  events,
  reminderDeliveries,
  reminderFetchBatches,
  sourceChanges,
  sourceItems,
  sourceRuns,
  users,
} from '../../../src/server/db/schema';
import { startSmtpFixture } from '../onboarding/smtp-fixture.mjs';

const execute = promisify(execFile);

export async function runPackagedScenario() {
  const url = assertSafeTestDatabaseUrl(
    process.env.TEST_DATABASE_URL,
    process.env.DATABASE_URL,
  );
  const db = getDb(url);
  const pool = getPool(url);
  const start = new Date('2026-12-01T05:00:00Z');
  const changed = new Date('2026-12-02T05:30:00Z');
  const firstTick = '2026-12-02T06:00:00Z';
  const revisedTick = '2026-12-05T06:00:00Z';
  const origin = 'http://127.0.0.1:3061';
  const userId = randomUUID();
  const externalIds = [userId + '-one', userId + '-two'];
  const batchIds: string[] = [];
  const runIds: string[] = [];
  const directory = await mkdtemp(join('/tmp', 'roznama-t004-smtp-'));
  let smtp: Awaited<ReturnType<typeof startSmtpFixture>> | undefined;
  try {
    const key = join(directory, 'key.pem');
    const cert = join(directory, 'cert.pem');
    await execute('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert,
    ]);
    smtp = await startSmtpFixture(
      { key: await readFile(key), cert: await readFile(cert) },
      { captureReminders: true },
    );
    await db.insert(users).values({
      id: userId,
      name: 'Fixture',
      email: 'delivery-' + userId + '@example.test',
      emailVerified: true,
    });
    await db.transaction(async (tx) => {
      await writeReminderChoices(
        tx,
        userId,
        {
          ...defaultChoices(),
          gazette: { mode: 'selected', ids: [] },
          consultation: { mode: 'all', ids: [] },
          events: ['close'],
          close: [3],
        },
        start,
      );
      await writeReminderChannel(tx, userId, 'email', start);
    });

    const revise = async (
      at: Date,
      mode: 'silent' | 'normal',
      dates: [string, string],
    ) => {
      await withReminderFetchBatch(
        pool,
        () => at,
        async (batchId) => {
          batchIds.push(batchId);
          const [run] = await db
            .insert(sourceRuns)
            .values({
              sourceId: 'istitlaa',
              runKey: randomUUID(),
              attempt: 1,
              trigger: 'manual',
              mode,
              startedAt: at,
              outcome: 'running',
              reminderBatchId: batchId,
            })
            .returning();
          if (!run) throw new Error('Missing packaged fixture source run');
          runIds.push(run.id);
          const items = externalIds.map(
            (externalId, index): ConsultationObservation => ({
              externalId,
              source: 'istitlaa',
              title: index === 0 ? 'استطلاع أول' : 'استطلاع ثان',
              officialUrl: 'https://example.test/fixture',
              taxonomyId: '1',
              entity: null,
              opening: '2026-11-28',
              closing: index === 0 ? dates[0] : dates[1],
              state: 'active',
              portalStatus: 'Valid',
              allowComment: true,
              hasResults: false,
              datesRaw: { startAr: '', endAr: '', startEn: '', endEn: '' },
            }),
          );
          const client = await pool.connect();
          try {
            await commitCompleteSnapshot(
              client,
              run,
              { complete: true, items, coverage: {}, warnings: [] },
              at,
            );
          } finally {
            client.release();
          }
        },
      );
    };
    await revise(start, 'silent', ['2026-12-05', '2026-12-09']);
    await revise(changed, 'normal', ['2026-12-08', '2026-12-11']);

    const env = {
      NODE_ENV: 'test' as const,
      PATH: process.env.PATH,
      PGUSER: process.env.PGUSER,
      PGPASSWORD: process.env.PGPASSWORD,
      NODE_OPTIONS: process.env.NODE_OPTIONS,
      DATABASE_URL: url,
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      TZ: 'Asia/Riyadh',
      BETTER_AUTH_SECRET: 'solely-for-a-local-fixture-0123456789',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USER: 'fixture',
      SMTP_PASSWORD: 'fixture-password',
      SMTP_FROM: 'fixture@example.test',
      NODE_EXTRA_CA_CERTS: cert,
    };

    async function tick(instant: string) {
      try {
        await execute(
          process.execPath,
          [
            '--import',
            resolve('tests/fixtures/reminders/freeze-clock.mjs'),
            resolve('dist/jobs/dispatch.cjs'),
          ],
          {
            env: { ...env, ROZNAMA_FIXTURE_CLOCK: instant },
            timeout: 20_000,
          },
        );
      } catch (error) {
        const failed = error as NodeJS.ErrnoException & {
          stdout?: string;
          stderr?: string;
          signal?: string;
        };
        const details = [
          failed.code ?? failed.signal ?? 'unknown',
          ...((failed.stdout ?? '').match(
            /"(?:category|database|event|errorCode|failure|kind)":"[^"]+"/g,
          ) ?? []),
          ...((failed.stderr ?? '').match(
            /(?:ERR_[A-Z_]+|[A-Z][A-Za-z]*Error: [A-Za-z ]{4,50})/g,
          ) ?? []),
        ];
        throw new Error(
          'Packaged dispatcher did not complete: ' +
            details.slice(0, 12).join(' '),
        );
      }
    }

    await tick(firstTick);
    const changeMessages = smtp.reminders.length;
    await tick(firstTick);
    const replayMessages = smtp.reminders.length - changeMessages;
    await tick(revisedTick);
    const reminderMessages =
      smtp.reminders.length - changeMessages - replayMessages;
    const work = await db
      .select()
      .from(reminderDeliveries)
      .where(eq(reminderDeliveries.userId, userId));
    const stale = work.find(
      (row) => row.dueAt.toISOString() === firstTick.replace('Z', '.000Z'),
    );
    const revised = work.find(
      (row) => row.dueAt.toISOString() === revisedTick.replace('Z', '.000Z'),
    );
    const [bundle] = await db
      .select()
      .from(changeDeliveries)
      .where(eq(changeDeliveries.userId, userId));
    const facts = await db
      .select()
      .from(sourceChanges)
      .where(
        and(
          inArray(sourceChanges.runId, runIds),
          eq(sourceChanges.kind, 'closing_changed'),
        ),
      );
    const hrefMatches = (raw: unknown, id: string | undefined) => {
      if (!id || typeof raw !== 'string') return false;
      const decoded = raw
        .replace(/=\r?\n/g, '')
        .replace(/=([A-F0-9]{2})/gi, (_, code: string) =>
          String.fromCharCode(Number.parseInt(code, 16)),
        );
      const href = origin + eventHref(id);
      return (
        decoded.includes(href) ||
        raw
          .replace(/\r?\n/g, '')
          .includes(Buffer.from(href).toString('base64').slice(16, -16))
      );
    };
    return {
      changeMessages,
      reminderMessages,
      unexpectedMessages: replayMessages,
      staleState: stale?.state,
      revisedState: revised?.state,
      bundleState: bundle?.state,
      bundledFacts: bundle?.sourceChangeIds.length,
      revisions: facts.map(({ oldDate, newDate, version }) => ({
        oldDate,
        newDate,
        version,
      })),
      oldVersion: stale?.scheduleVersion,
      newVersion: revised?.scheduleVersion,
      linksMatched:
        hrefMatches(smtp.reminders[0], bundle?.eventId) &&
        hrefMatches(smtp.reminders[1], revised?.eventId),
    };
  } finally {
    await smtp?.close();
    await rm(directory, { recursive: true, force: true });
    await db.delete(users).where(eq(users.id, userId));
    await db.delete(sourceChanges).where(inArray(sourceChanges.runId, runIds));
    const items = await db
      .select({ id: sourceItems.id })
      .from(sourceItems)
      .where(inArray(sourceItems.externalId, externalIds));
    await db.delete(events).where(
      inArray(
        events.sourceItemId,
        items.map(({ id }) => id),
      ),
    );
    await db.delete(sourceItems).where(
      inArray(
        sourceItems.id,
        items.map(({ id }) => id),
      ),
    );
    await db.delete(sourceRuns).where(inArray(sourceRuns.id, runIds));
    await db
      .delete(reminderFetchBatches)
      .where(inArray(reminderFetchBatches.id, batchIds));
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const url = assertSafeTestDatabaseUrl(
    process.env.TEST_DATABASE_URL,
    process.env.DATABASE_URL,
  );
  void (async () => {
    try {
      const directory = process.env.ROZNAMA_T004_EVIDENCE;
      if (directory !== '/tmp/roznama-t004-evidence')
        throw new Error('Invalid fixture evidence directory');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await migrate(getDb(url), { migrationsFolder: './drizzle' });
      const evidence = await runPackagedScenario();
      await writeFile(
        join(directory, 'packaged-transcript.json'),
        JSON.stringify(evidence, null, 2) + '\n',
        { mode: 0o600 },
      );
    } finally {
      await closeDb(url);
    }
  })().catch(() => {
    process.stderr.write('Packaged dispatch fixture failed\n');
    process.exitCode = 1;
  });
}
