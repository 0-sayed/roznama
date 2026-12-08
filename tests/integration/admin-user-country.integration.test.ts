import { ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRoznamaAuth } from '../../src/modules/auth/server';
import { closeDb } from '../../src/server/db/client';
import { users } from '../../src/server/db/schema';
import {
  migrateOnboardingDb,
  onboardingDb as db,
  testDatabaseUrl,
} from './helpers/onboarding-db';

const origin = 'http://127.0.0.1:3362';
const prefix = randomUUID();
const email = prefix + '-country@example.test';
const captured = new Map<string, string>();
const auth = createRoznamaAuth({
  db,
  origin,
  secret: 'roznama-country-integration-fixture-secret-' + prefix,
  sendLoginCode: ({ email: to, otp }) => {
    captured.set(to, otp);
    return Promise.resolve();
  },
});

beforeAll(migrateOnboardingDb);
afterAll(async () => {
  await db.delete(users).where(eq(users.email, email));
  await closeDb(testDatabaseUrl);
});

async function signInFrom(ip: string) {
  const headers = new Headers({ origin, 'x-forwarded-for': ip });
  await auth.api.sendVerificationOTP({
    body: { email, type: 'sign-in' },
    headers,
  });
  const otp = captured.get(email);
  ok(otp);
  const response = await auth.api.signInEmailOTP({
    body: { email, otp },
    headers,
    asResponse: true,
  });
  expect(response.ok).toBe(true);
  const [row] = await db
    .select({ country: users.country })
    .from(users)
    .where(eq(users.email, email));
  return row?.country;
}

it('stores only the country of the latest sign-in and keeps it when unknown', async () => {
  expect(await signInFrom('212.26.17.1')).toBe('SA');
  expect(await signInFrom('8.8.8.8')).toBe('US');
  expect(await signInFrom('10.0.0.1')).toBe('US');
});
