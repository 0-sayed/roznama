import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../../src/app/api/admin/source-fetch/route';
import { runSourceFetches } from '../../src/modules/sources/runner';
import { sourceFetchRequests, sourceRuns } from '../../src/server/db/schema';
import {
  installSourceDatabaseHooks,
  sourceDb as db,
  testDatabaseUrl,
} from './helpers/source-db';

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('../../src/modules/auth/server', () => ({
  getRoznamaAuth: () => ({ api: { getSession } }),
}));

installSourceDatabaseHooks();
const origin = 'http://127.0.0.1:3061';
const authorized = {
  user: { email: 'OWNER@EXAMPLE.TEST', emailVerified: true },
};
const input = { source: 'uqn', mode: 'silent' };
const request = (body: unknown = input, from = origin) =>
  new Request(origin + '/api/admin/source-fetch', {
    method: 'POST',
    headers: { origin: from, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.stubEnv('APP_ORIGIN', origin);
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('DATABASE_URL', testDatabaseUrl);
  vi.stubEnv('ADMIN_EMAIL_ALLOWLIST', ' owner@example.test ');
  getSession.mockReset().mockResolvedValue(authorized);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('The web request must not fetch');
    }),
  );
});
afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  [null, 'owner@example.test', origin],
  [
    { user: { email: 'owner@example.test', emailVerified: false } },
    'owner@example.test',
    origin,
  ],
  [
    { user: { email: 'other@example.test', emailVerified: true } },
    'owner@example.test',
    origin,
  ],
  [authorized, '', origin],
  [authorized, 'owner@example.test, invalid', origin],
  [authorized, 'owner@example.test', 'https://cross-origin.example.test'],
])(
  'denies unauthorized requests without queue rows',
  async (session, allowlist, from) => {
    getSession.mockResolvedValue(session);
    vi.stubEnv('ADMIN_EMAIL_ALLOWLIST', allowlist);
    expect((await POST(request(input, from))).status).toBe(403);
    expect(await db.select().from(sourceFetchRequests)).toEqual([]);
  },
);

it('rejects malformed and oversized requests', async () => {
  expect((await POST(request({ source: 'other' }))).status).toBe(400);
  expect(
    (await POST(request({ source: 'uqn', payload: 'x'.repeat(1100) }))).status,
  ).toBe(400);
  expect(await db.select().from(sourceFetchRequests)).toEqual([]);
});

it('deduplicates concurrent requests and leaves the job to claim the requested mode', async () => {
  const results = await Promise.all([POST(request()), POST(request())]);
  expect(results.map(({ status }) => status)).toEqual([202, 202]);
  const [a, b] = await Promise.all(results.map((response) => response.json()));
  expect(a).toEqual(b);
  expect((await POST(request({ ...input, mode: 'normal' }))).status).toBe(409);
  expect(await db.select().from(sourceFetchRequests)).toMatchObject([
    { id: a.requestId, state: 'pending' },
  ]);
  expect(await db.select().from(sourceRuns)).toEqual([]);
  const now = new Date('2026-12-01T07:30:00+03:00');
  await runSourceFetches({
    databaseUrl: testDatabaseUrl,
    mode: 'normal',
    now: () => now,
    getForSource: () => () =>
      Promise.resolve({
        status: 200,
        text: 'malformed fixture',
        validators: {},
      }),
    log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
  });
  expect(await db.select().from(sourceRuns)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        trigger: 'manual',
        mode: 'silent',
        requestId: a.requestId,
      }),
    ]),
  );
});
