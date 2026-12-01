import { z } from 'zod';
import { ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createRoznamaAuth } from '../../src/modules/auth/server';
import { closeDb } from '../../src/server/db/client';
import { accounts, sessions, users } from '../../src/server/db/schema';
import {
  createGoogleFixture,
  googleFixtureClientId,
} from '../fixtures/onboarding/fake-google.mjs';
import {
  migrateOnboardingDb,
  onboardingDb as db,
  testDatabaseUrl,
} from './helpers/onboarding-db';

const origin = 'http://127.0.0.1:3361';
const verifiedEmail = randomUUID() + '@example.test';
const deniedEmail = randomUUID() + '@example.test';
const existingEmail = randomUUID() + '@example.test';
const google = createGoogleFixture();
const auth = createRoznamaAuth({
  db,
  origin,
  secret: 'roznama-google-integration-fixture-secret',
  google: {
    clientId: googleFixtureClientId,
    clientSecret: 'fixture-google-secret',
  },
});

beforeAll(async () => {
  await migrateOnboardingDb();
  await db.insert(users).values({
    id: randomUUID(),
    name: 'Fixture',
    email: existingEmail,
    emailVerified: true,
  });
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => {
  await db
    .delete(users)
    .where(inArray(users.email, [verifiedEmail, deniedEmail, existingEmail]));
  await closeDb(testDatabaseUrl);
});

async function start(callbackURL = origin + '/onboarding/complete') {
  return auth.api.signInSocial({
    headers: new Headers({ origin }),
    body: {
      provider: 'google',
      callbackURL,
      errorCallbackURL: origin + '/sign-in',
      disableRedirect: true,
    },
    asResponse: true,
  });
}

async function callback(
  email: string,
  verified: boolean | undefined,
  options: {
    sub?: string;
    alterState?: boolean;
    omitCookie?: boolean;
  } = {},
) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    google.fetch(input, init),
  );
  const response = await start();
  expect(response.ok).toBe(true);
  const startBody = z.object({ url: z.url() }).parse(await response.json());
  const url = google.authorize(startBody.url, {
    email,
    email_verified: verified,
    sub: options.sub ?? email,
  });
  if (options.alterState) url.searchParams.set('state', 'altered');
  const cookie = response.headers
    .getSetCookie()
    .map((item) => item.split(';')[0])
    .join('; ');
  return auth.handler(
    new Request(url, {
      headers: options.omitCookie ? undefined : { cookie },
    }),
  );
}

it('verifies Google state, PKCE and ownership before open signup and a DB session', async () => {
  const response = await callback(verifiedEmail, true);
  expect(response.headers.get('location')).toBe(
    origin + '/onboarding/complete',
  );
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, verifiedEmail));
  expect(rows).toHaveLength(1);
  const user = rows[0];
  ok(user);
  expect(user.emailVerified).toBe(true);
  expect(
    await db.select().from(sessions).where(eq(sessions.userId, user.id)),
  ).toHaveLength(1);
  expect(
    response.headers
      .getSetCookie()
      .some((value) => value.includes('session_token=')),
  ).toBe(true);

  const denied = await callback(verifiedEmail, false);
  expect(
    denied.headers
      .getSetCookie()
      .some((value) => value.includes('session_token=')),
  ).toBe(false);
  expect(
    await db.select().from(sessions).where(eq(sessions.userId, user.id)),
  ).toHaveLength(1);
});

it('matches the same verified address to its existing account', async () => {
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, existingEmail));
  const response = await callback(existingEmail.toUpperCase(), true);
  expect(response.headers.get('location')).toBe(
    origin + '/onboarding/complete',
  );
  ok(existing);
  const linked = await db
    .select()
    .from(accounts)
    .where(eq(accounts.userId, existing.id));
  expect(linked).toHaveLength(1);
  expect(linked[0]?.providerId).toBe('google');
});

it('denies absent verification, tampered state and state whose browser cookie expired', async () => {
  for (const response of [
    await callback(deniedEmail, undefined),
    await callback(deniedEmail, true, { alterState: true }),
    await callback(deniedEmail, true, { omitCookie: true }),
  ]) {
    expect(
      response.headers
        .getSetCookie()
        .some((value) => value.includes('session_token=')),
    ).toBe(false);
  }
  expect(
    await db.select().from(users).where(eq(users.email, deniedEmail)),
  ).toHaveLength(0);
  const unsafe = await auth.handler(
    new Request(origin + '/api/auth/sign-in/social', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        callbackURL: 'https://external.example/callback',
      }),
    }),
  );
  expect(unsafe.status).toBeGreaterThanOrEqual(400);
});
