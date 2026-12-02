import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import * as feedRoute from '../../src/app/cal/[file]/route';
import { writeFeedId } from '../../src/modules/feeds/repository';
import { signFeedId } from '../../src/modules/feeds/token';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { saveChoices } from '../../src/modules/preferences/repository';
import { saveSettings } from '../../src/modules/preferences/settings';
import { users } from '../../src/server/db/schema';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

installSourceDatabaseHooks();
afterEach(() => vi.unstubAllEnvs());

it('serves_only_filtered_events_and_rejects_revoked_ids', async () => {
  const id = randomUUID();
  const key = 'fixture-feed-read-key';
  const now = new Date('2026-12-02T05:00:00Z');
  vi.stubEnv('DATABASE_URL', testDatabaseUrl);
  vi.stubEnv('CALENDAR_FEED_SECRET', key);
  const fixture = await seedCalendar(db, {
    now,
    today: '2026-12-02',
    scenario: 'populated',
  });
  try {
    await db
      .insert(users)
      .values({ id, name: 'Fixture', email: id + '@example.test' });
    await saveChoices(db, id, defaultChoices());
    const write = (action: 'open' | 'rotate') =>
      db.transaction((tx) => writeFeedId(tx, id, action, now));
    const current = requiredFixture(await write('open'));
    const encoded = signFeedId(current, key);
    const read = (file: string, cookie?: string) =>
      feedRoute.GET(
        new Request('http://127.0.0.1/cal/', {
          headers: cookie ? { cookie } : undefined,
        }),
        { params: Promise.resolve({ file }) },
      );
    const uid = (fixtureKey: string) =>
      createHash('sha256')
        .update(requiredFixture(fixture.records[fixtureKey]).id)
        .digest('base64url') + '@roznama';
    async function checkFiltered(file: string, closeOnly = false) {
      const response = await read(file);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(
        'text/calendar; charset=utf-8',
      );
      expect(response.headers.get('cache-control')).toContain('no-store');
      const ics = await response.text();
      const actual = [...ics.matchAll(/^UID:(.+)\r$/gm)]
        .map((match) => match[1])
        .sort();
      const closing = ['sameDayClose', 'closedClose', 'revisionClose'];
      const other = ['known', 'knownEffect', 'sameDayOpen'];
      for (const included of closeOnly ? closing : [...closing, ...other])
        expect(actual).toContain(uid(included));
      const excluded = ['excluded', 'unclassified', 'sectorClose'];
      for (const key of closeOnly ? [...excluded, ...other] : excluded)
        expect(actual).not.toContain(uid(key));
      expect(ics).not.toContain('@example.test\r\n');
    }
    await checkFiltered(encoded + '.ics');
    await db.transaction((tx) =>
      saveSettings(
        tx,
        id,
        {
          section: 'choices',
          choices: {
            gazette: defaultChoices().gazette,
            consultation: defaultChoices().consultation,
            events: ['close'],
          },
        },
        now,
      ),
    );
    await checkFiltered(encoded + '.ics', true);
    expect(await write('open')).toBe(current);
    for (const invalid of [
      signFeedId(current, key + '-wrong') + '.ics',
      signFeedId(randomUUID(), key) + '.ics',
      encoded + '.json',
    ]) {
      const response = await read(invalid);
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
    const replacement = requiredFixture(await write('rotate'));
    expect(
      (await read(encoded + '.ics', 'fixture-session=opaque')).status,
    ).toBe(404);
    await checkFiltered(signFeedId(replacement, key) + '.ics', true);
    expect('POST' in feedRoute).toBe(false);
  } finally {
    await db.delete(users).where(eq(users.id, id));
    await fixture.cleanup();
  }
});
