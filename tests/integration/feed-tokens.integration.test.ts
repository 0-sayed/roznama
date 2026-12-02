import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '../../src/app/api/settings/feed/route';
import { requireSession } from '../../src/modules/auth/guards';
import { writeFeedId } from '../../src/modules/feeds/repository';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { saveChoices } from '../../src/modules/preferences/repository';
import { calendarFeeds, users } from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

vi.mock('../../src/modules/auth/guards', () => ({ requireSession: vi.fn() }));
installSourceDatabaseHooks();

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(requireSession).mockReset();
});

it('opens_idempotently_and_rotates_only_the_owner', async () => {
  const origin = 'http://127.0.0.1:3165';
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('DATABASE_URL', testDatabaseUrl);
  vi.stubEnv('CALENDAR_FEED_SECRET', 'fixture-settings-feed-key');
  const ids = [randomUUID(), randomUUID()];
  const [a, b] = ids as [string, string];
  await db
    .insert(users)
    .values(
      ids.map((id) => ({ id, name: 'Fixture', email: id + '@example.test' })),
    );
  try {
    for (const id of ids) await saveChoices(db, id, defaultChoices());
    const now = new Date('2026-12-02T06:00:00Z');
    const write = (id: string, action: 'open' | 'rotate') =>
      db.transaction((tx) => writeFeedId(tx, id, action, now));
    const [first, second] = await Promise.all([
      write(a, 'open'),
      write(a, 'open'),
    ]);
    expect(Boolean(first && first === second)).toBe(true);
    const call = (body: unknown, requestOrigin = origin) =>
      POST(
        new Request(origin + '/api/settings/feed', {
          method: 'POST',
          body: JSON.stringify(body),
          headers: {
            origin: requestOrigin,
            'content-type': 'application/json',
          },
        }),
      );
    vi.mocked(requireSession).mockResolvedValue(null);
    expect((await call({ action: 'open' })).status).toBe(403);
    vi.mocked(requireSession).mockResolvedValue({
      user: { id: b },
    } as NonNullable<Awaited<ReturnType<typeof requireSession>>>);
    expect(
      (await call({ action: 'rotate' }, 'https://other.example.test')).status,
    ).toBe(403);
    expect((await call({ action: 'rotate', userId: a })).status).toBe(400);
    const response = await call({ action: 'open' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const urls = (await response.json()) as {
      appleUrl: string;
      copyUrl: string;
    };
    expect(new URL(urls.copyUrl).origin).toBe(origin);
    expect(new URL(urls.appleUrl).protocol).toBe('webcal:');
    const oldB = await write(b, 'open');
    expect((await call({ action: 'rotate' })).status).toBe(200);
    expect((await write(b, 'open')) === oldB).toBe(false);
    expect((await write(a, 'open')) === first).toBe(true);
    expect(
      (await db.select().from(calendarFeeds).where(eq(calendarFeeds.userId, b)))
        .length,
    ).toBe(1);
  } finally {
    for (const id of ids) await db.delete(users).where(eq(users.id, id));
  }
});
