import { ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createRoznamaAuth } from '../../src/modules/auth/server';
import { createOtpRateLimiter } from '../../src/modules/auth/otp-rate-limit';
import { closeDb } from '../../src/server/db/client';
import {
  otpRequestLimits,
  users,
  verification,
} from '../../src/server/db/schema';
import {
  migrateOnboardingDb,
  onboardingDb as db,
  testDatabaseUrl,
} from './helpers/onboarding-db';

const origin = 'http://127.0.0.1:3361';
const prefix = randomUUID();
const secret = 'roznama-email-integration-fixture-secret-' + prefix;
const captured = new Map<string, string>();
let fails = false;
const authOptions = {
  db,
  origin,
  secret,
  sendLoginCode: ({ email, otp }: { email: string; otp: string }) => {
    if (fails) return Promise.reject(new Error('private SMTP diagnostic'));
    captured.set(email, otp);
    return Promise.resolve();
  },
};
const auth = createRoznamaAuth(authOptions);
const other = createRoznamaAuth(authOptions);
const headers = new Headers({ origin });
function fixtureEmail(label: string) {
  return prefix + '-' + label + '@example.test';
}
const addresses = [
  'first',
  'expired',
  'attempts',
  'race',
  'resend',
  'failure',
].map(fixtureEmail);

beforeAll(migrateOnboardingDb);
afterAll(async () => {
  await db.delete(users).where(inArray(users.email, addresses));
  await db
    .delete(verification)
    .where(like(verification.identifier, '%' + prefix + '%'));
  await closeDb(testDatabaseUrl);
});

async function issue(email: string) {
  const response = await auth.api.sendVerificationOTP({
    body: { email, type: 'sign-in' },
    headers,
    asResponse: true,
  });
  expect(response.ok).toBe(true);
  const otp = captured.get(email);
  expect(otp).toMatch(/^\d{6}$/);
  ok(otp);
  return otp;
}

function verify(email: string, otp: string, instance = auth) {
  return instance.api.signInEmailOTP({
    body: { email, otp },
    headers,
    asResponse: true,
  });
}

it('stores a keyed digest with a ten minute lifetime and consumes the code once', async () => {
  const email = fixtureEmail('first');
  const start = Date.now();
  const otp = await issue(email);
  const [row] = await db
    .select()
    .from(verification)
    .where(like(verification.identifier, '%' + email));
  ok(row);
  expect(row.value).toMatch(/^[a-f0-9]{64}:0$/);
  expect(row.expiresAt.getTime() - start).toBeGreaterThanOrEqual(599_000);
  expect(row.expiresAt.getTime() - start).toBeLessThanOrEqual(601_000);
  expect((await verify(email, otp)).ok).toBe(true);
  expect((await verify(email, otp)).ok).toBe(false);
  const [user] = await db.select().from(users).where(eq(users.email, email));
  expect(user?.emailVerified).toBe(true);
});

it('denies an expired code and a valid code after three wrong attempts', async () => {
  const expired = fixtureEmail('expired');
  const first = await issue(expired);
  await db
    .update(verification)
    .set({ expiresAt: new Date(0) })
    .where(like(verification.identifier, '%' + expired));
  expect((await verify(expired, first)).ok).toBe(false);
  const email = fixtureEmail('attempts');
  const otp = await issue(email);
  const wrong = otp === '100000' ? '100001' : '100000';
  for (let n = 0; n < 3; n++)
    expect((await verify(email, wrong)).ok).toBe(false);
  expect((await verify(email, otp)).ok).toBe(false);
});

it('creates at most one session when separate auth instances submit the same code', async () => {
  const email = fixtureEmail('race');
  const otp = await issue(email);
  const wrong = otp === '100000' ? '100001' : '100000';
  const outcomes = await Promise.all([
    verify(email, otp),
    verify(email, otp, other),
    verify(email, wrong, other),
  ]);
  expect(outcomes.filter(({ ok }) => ok).length).toBeLessThanOrEqual(1);
  const outcomesRetry = outcomes.some(({ ok }) => ok)
    ? []
    : [await verify(email, otp)];
  expect([...outcomes, ...outcomesRetry].filter(({ ok }) => ok)).toHaveLength(
    1,
  );
  expect((await verify(email, otp, other)).ok).toBe(false);
});

it('replaces a previous code when resending', async () => {
  const email = fixtureEmail('resend');
  const previous = await issue(email);
  const [before] = await db
    .select()
    .from(verification)
    .where(like(verification.identifier, '%' + email));
  const current = await issue(email);
  const rows = await db
    .select()
    .from(verification)
    .where(like(verification.identifier, '%' + email));
  expect(rows).toHaveLength(1);
  if (previous !== current) {
    expect(rows[0]?.value).not.toBe(before?.value);
    expect((await verify(email, previous)).ok).toBe(false);
  }
  expect((await verify(email, current)).ok).toBe(true);
});

it('does not expose transport diagnostics to the caller', async () => {
  fails = true;
  try {
    const response = await auth.api.sendVerificationOTP({
      body: { email: fixtureEmail('failure'), type: 'sign-in' },
      headers,
      asResponse: true,
    });
    expect(await response.text()).not.toContain('private SMTP diagnostic');
  } finally {
    fails = false;
  }
});

it('enforces both fixed windows atomically under concurrency', async () => {
  const now = new Date('2090-01-01T00:00:00.000Z');
  // Separate from the real clock so this test can clean its own window.
  const limiter = createOtpRateLimiter(db, secret, () => now);
  try {
    const email = prefix + '@example.test';
    const emailResults = await Promise.all(
      Array.from({ length: 7 }, (_, index) =>
        limiter.reserveOtpSend(
          index % 2 ? email.toUpperCase() : email,
          '192.0.2.' + String(index + 1),
        ),
      ),
    );
    expect(emailResults.filter(Boolean)).toHaveLength(3);
    const ipResults = await Promise.all(
      Array.from({ length: 18 }, (_, index) =>
        limiter.reserveOtpSend(
          String(index) + email,
          index % 2 ? '::ffff:192.0.2.40' : '192.0.2.40',
        ),
      ),
    );
    expect(ipResults.filter(Boolean)).toHaveLength(15);
    now.setTime(now.getTime() + 15 * 60 * 1000);
    expect(await limiter.reserveOtpSend(email, '192.0.2.40')).toBe(true);
  } finally {
    await db
      .delete(otpRequestLimits)
      .where(
        inArray(otpRequestLimits.windowStart, [
          new Date('2090-01-01T00:00:00.000Z'),
          new Date('2090-01-01T00:15:00.000Z'),
        ]),
      );
  }
});
