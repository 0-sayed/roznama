import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { and, count, eq } from 'drizzle-orm';
import { writeFeedId } from '../../../src/modules/feeds/repository';
import { signFeedId } from '../../../src/modules/feeds/token';
import { defaultChoices } from '../../../src/modules/preferences/choices';
import {
  writeReminderChannel,
  writeReminderChoices,
} from '../../../src/modules/preferences/writes';
import { runDispatch } from '../../../src/modules/reminders/dispatch';
import { createPortalGet } from '../../../src/modules/sources/http';
import { runSourceFetches } from '../../../src/modules/sources/runner';
import type { FetchIntent } from '../../../src/modules/sources/types';
import { closeDb, getDb } from '../../../src/server/db/client';
import {
  changeDeliveries,
  events,
  sourceChanges,
  sourceItems,
  users,
} from '../../../src/server/db/schema';
import { createPortalFixtureFetch } from '../sources/transport.mjs';

let phase = 'configuration';

async function rehearse() {
  const databaseUrl = process.env.DATABASE_URL ?? '';
  const database = new URL(databaseUrl);
  const origin = new URL(process.env.APP_ORIGIN ?? '');
  assert(
    database.hostname === 'postgres' &&
      database.pathname === '/roznama_t006_rehearsal',
  );
  assert(
    origin.origin === 'https://127.0.0.1:13443' &&
      origin.origin === process.env.BETTER_AUTH_URL,
  );
  assert(
    !process.env.SMTP_HOST &&
      !process.env.VAPID_PRIVATE_KEY &&
      !process.env.GOOGLE_CLIENT_ID,
  );
  const secret = process.env.CALENDAR_FEED_SECRET;
  assert(secret);

  phase = 'fixture account';
  const db = getDb(databaseUrl);
  const userId = randomUUID();
  const firstSlot = new Date('2026-12-12T07:30:00+03:00');
  const secondSlot = new Date('2026-12-12T17:30:00+03:00');
  const discardLog = () => undefined;
  const log = { info: discardLog, warn: discardLog, error: discardLog };
  let requests = 0;
  async function fetchAt(at: Date, intent: FetchIntent, revision = false) {
    const fixture = createPortalFixtureFetch('/app/rehearsal-fixtures', {
      strict: true,
      revision,
    });
    const result = await runSourceFetches({
      databaseUrl,
      now: () => at,
      mode: intent === 'backfill' ? 'silent' : 'normal',
      intent,
      log,
      getForSource: (source, signal) =>
        createPortalGet(source, {
          userAgent: 'Roznama fixture',
          signal,
          fetch: (...args) => {
            requests++;
            return fixture(...args);
          },
        }),
    });
    assert(result.ok, 'Both fixture sources must finish');
  }

  await db.insert(users).values({
    id: userId,
    name: 'Fixture',
    email: 'rehearsal@example.test',
    emailVerified: true,
  });
  const feedId = await db.transaction(async (tx) => {
    phase = 'fixture preferences';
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
      firstSlot,
    );
    phase = 'fixture delivery choice';
    await writeReminderChannel(tx, userId, 'email', firstSlot);
    phase = 'fixture feed setup';
    return writeFeedId(tx, userId, 'open', firstSlot);
  });
  assert(feedId);

  async function deadline() {
    const [row] = await db
      .select({
        id: events.id,
        date: events.eventDate,
        version: events.scheduleVersion,
      })
      .from(events)
      .innerJoin(sourceItems, eq(sourceItems.id, events.sourceItemId))
      .where(
        and(
          eq(sourceItems.externalId, 'fixture-1'),
          eq(events.type, 'consultation_close'),
        ),
      );
    assert(row, 'Expected fixture consultation deadline');
    return row;
  }

  const dispatch = (at: Date) =>
    runDispatch({ databaseUrl, clock: () => at, log });
  phase = 'silent baseline';
  await fetchAt(firstSlot, 'backfill');
  const initial = await deadline();
  assert.equal(initial.date, '2027-01-08');
  const [published] = await db.select({ total: count() }).from(events);
  assert(published && published.total > 0);
  phase = 'baseline dispatch';
  await dispatch(firstSlot);
  const [baseline] = await db.select({ total: count() }).from(changeDeliveries);
  assert.equal(baseline?.total, 0);

  phase = 'deadline revision';
  await fetchAt(secondSlot, 'scheduled', true);
  const revised = await deadline();
  assert.deepEqual(revised, {
    id: initial.id,
    date: '2027-01-07',
    version: initial.version + 1,
  });
  phase = 'revision dispatch';
  await dispatch(secondSlot);
  await fetchAt(secondSlot, 'scheduled', true);
  await dispatch(secondSlot);
  const [revision] = await db
    .select({ total: count() })
    .from(sourceChanges)
    .where(
      and(
        eq(sourceChanges.eventId, revised.id),
        eq(sourceChanges.immediateEligible, true),
      ),
    );
  const [planned] = await db.select({ total: count() }).from(changeDeliveries);
  assert.equal(revision?.total, 1);
  assert.equal(planned?.total, 1);

  phase = 'empty manual claim';
  const before = requests;
  await fetchAt(secondSlot, 'claim-only', true);
  assert.equal(requests, before);
  phase = 'private feed fixture';
  await writeFile(
    '/app/rehearsal-out/feed-paths',
    [
      '/cal/' + signFeedId(feedId, secret) + '.ics',
      '/cal/' + signFeedId(randomUUID(), secret) + '.ics',
    ].join('\n') + '\n',
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      published: published.total,
      baselineNotifications: 0,
      revisedEvents: 1,
      eligibleChanges: revision.total,
      plannedChangeRows: planned.total,
      emptyClaimRequests: requests - before,
    }),
  );
}

void rehearse()
  .catch((error: unknown) => {
    if (error instanceof assert.AssertionError) console.error(error.message);
    else {
      const cause = error instanceof Error ? (error.cause ?? error) : error;
      const code =
        cause && typeof cause === 'object' && 'code' in cause
          ? cause.code
          : null;
      console.error(
        'Offline fixture rehearsal failed during ' +
          phase +
          (typeof code === 'string' && /^[A-Z0-9_]{1,25}$/.test(code)
            ? ' (' + code + ').'
            : '.'),
      );
    }
    process.exitCode = 1;
  })
  .finally(() => closeDb(process.env.DATABASE_URL ?? ''));
