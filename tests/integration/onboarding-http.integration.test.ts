import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ok } from 'node:assert/strict';
import { z } from 'zod';
import { requireAdmin } from '../../src/modules/auth/guards';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createOnboardingHttp } from '../../src/modules/auth/onboarding-http';
import { createRoznamaAuth } from '../../src/modules/auth/server';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { closeDb } from '../../src/server/db/client';
import {
  onboardingDrafts,
  users,
  verification,
} from '../../src/server/db/schema';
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
const prefix = randomUUID();
const email = prefix + '@example.test';
const googleEmail = prefix + '-google@example.test';
const failedEmail = prefix + '-failed@example.test';
const secret = 'roznama-http-integration-fixture-' + prefix;
let otp = '';
const auth = createRoznamaAuth({
  db,
  origin,
  secret,
  google: { clientId: googleFixtureClientId, clientSecret: 'fixture-secret' },
  sendLoginCode(message) {
    if (message.email === failedEmail)
      return Promise.reject(new Error('fixture-only failure'));
    otp = message.otp;
    return Promise.resolve();
  },
});
const http = createOnboardingHttp({
  db,
  auth,
  origin,
  secret,
  googleEnabled: true,
  emailEnabled: true,
});

beforeAll(migrateOnboardingDb);
afterAll(async () => {
  await db.delete(users).where(inArray(users.email, [email, googleEmail]));
  await db
    .delete(verification)
    .where(like(verification.identifier, '%' + prefix + '%'));
  await closeDb(testDatabaseUrl);
});

function request(
  body: unknown,
  options: {
    path?: string;
    origin?: string;
    cookie?: string;
    ip?: string;
  } = {},
) {
  return new Request(
    origin + (options.path ?? '/api/onboarding/auth/request-code'),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: options.origin ?? origin,
        ...(options.ip ? { 'x-roznama-client-ip': options.ip } : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: JSON.stringify(body),
    },
  );
}

function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
}

it('normalizes a rejected sign-out into a non-cacheable response', async () => {
  const responseApi: {
    signOut(options: { headers: Headers; asResponse: true }): Promise<Response>;
  } = auth.api;
  const signOut = vi
    .spyOn(responseApi, 'signOut')
    .mockResolvedValueOnce(
      Response.json({ message: 'internal detail' }, { status: 429 }),
    );
  try {
    const response = await http.authSignOut(
      request({}, { path: '/api/auth/sign-out' }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'auth_failed' });
  } finally {
    signOut.mockRestore();
  }
});

it('bounds anonymous staging by IP even when neither auth provider is enabled', async () => {
  const anonymous = createOnboardingHttp({
    db,
    origin,
    googleEnabled: false,
    emailEnabled: false,
    localIp: false,
  });
  const ip =
    'fd00:' +
    randomBytes(14)
      .toString('hex')
      .replace(/(.{4})(?=.)/g, '$1:');
  const stage = (client: string) =>
    anonymous.stage(
      request(
        { choices: defaultChoices() },
        { path: '/api/onboarding/draft', ip: client },
      ),
    );
  const responses = await Promise.all(
    Array.from({ length: 16 }, () => stage(ip)),
  );
  try {
    expect(responses.filter((response) => response.ok)).toHaveLength(15);
    const blocked = responses.find((response) => response.status === 429);
    ok(blocked);
    expect(await blocked.json()).toEqual({ error: 'auth_failed' });
    expect(cookies(blocked)).toBe('');
    const independent = await stage(ip.replace(/^fd00/, 'fd01'));
    responses.push(independent);
    expect(independent.ok).toBe(true);
  } finally {
    const hashes = responses.flatMap((response) => {
      const token = /(?:^|; )roznama-draft=([^;]+)/.exec(
        cookies(response),
      )?.[1];
      return token ? [createHash('sha256').update(token).digest('hex')] : [];
    });
    await db
      .delete(onboardingDrafts)
      .where(inArray(onboardingDrafts.tokenHash, hashes));
  }
});

it('rejects cross-origin writes, client return targets, raw routes, forgeable owners, and disabled providers', async () => {
  expect(
    (
      await http.authAction(
        request({ email }, { origin: 'https://bad.example' }),
        'request-code',
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await http.authAction(
        request({ intent: 'setup', callbackURL: 'https://bad.example' }),
        'google',
      )
    ).status,
  ).toBe(400);
  for (const raw of [
    'email-otp/send-verification-otp',
    'sign-in/email-otp',
    'account/link',
  ]) {
    expect(
      (
        await http.authCallback(
          request({ email }, { path: '/api/auth/' + raw }),
        )
      ).status,
    ).toBe(404);
  }
  expect((await http.complete(request({}))).status).toBe(401);
  expect((await http.complete(request({ userId: 'guessed' }))).status).toBe(
    400,
  );
  const disabled = createOnboardingHttp({
    db,
    origin,
    googleEnabled: false,
    emailEnabled: false,
  });
  expect(
    (await disabled.authAction(request({ email }), 'request-code')).status,
  ).toBe(503);
});

it('uses generic request and verification responses, then finalizes a staged account draft', async () => {
  const choices = { ...defaultChoices(), effect: [] };
  const invalid = await http.stage(
    request({ choices: { ...choices, events: [] } }),
  );
  expect(invalid.status).toBe(400);
  const draft = await http.stage(request({ choices }));
  expect(draft.status).toBe(200);
  expect(draft.headers.getSetCookie()[0]).toContain('HttpOnly');
  const issued = await http.authAction(request({ email }), 'request-code');
  expect(issued.status).toBe(202);
  const unaccepted = await http.authAction(
    request({
      email,
      code: otp === '000000' ? '000001' : '000000',
      intent: 'setup',
    }),
    'verify-code',
  );
  expect(unaccepted.status).toBe(400);
  const signed = await http.authAction(
    request({ email, code: otp, intent: 'setup' }),
    'verify-code',
  );
  expect(signed.ok).toBe(true);
  const sessionCookie = cookies(signed);
  expect(sessionCookie).toContain('session_token=');
  const headers = new Headers({ cookie: sessionCookie });
  expect(await requireAdmin(headers, new Set(), auth)).toBeNull();
  expect(
    (await requireAdmin(headers, new Set([email]), auth))?.user.email,
  ).toBe(email);
  expect(await requireAdmin(new Headers(), new Set([email]), auth)).toBeNull();
  expect(await signed.json()).toEqual({ success: true });

  const completed = await http.complete(
    request({}, { cookie: [sessionCookie, cookies(draft)].join('; ') }),
  );
  expect(completed.status).toBe(200);
  expect(await completed.json()).toEqual({
    choices,
    channel: 'off',
    savedDraft: true,
    publicVapidKey: null,
    emailAvailable: true,
  });
  expect(completed.headers.getSetCookie()[0]).toContain('Max-Age=0');
  const reused = await http.authAction(
    request({ email, code: otp, intent: 'setup' }),
    'verify-code',
  );
  expect(await reused.json()).toEqual(await unaccepted.json());

  const expected = await issued.json();
  for (const address of [email, email, email, failedEmail]) {
    const response = await http.authAction(
      request({ email: address }),
      'request-code',
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual(expected);
  }
});

it('uses fixed Google returns and leaves an abandoned draft out of existing-account sign-in', async () => {
  const google = createGoogleFixture();
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    google.fetch(input, init),
  );
  let draftHash: string | undefined;
  try {
    const draft = await http.stage(
      request({ choices: { ...defaultChoices(), close: [] } }),
    );
    const token = cookies(draft).split('=')[1];
    ok(token);
    draftHash = createHash('sha256').update(token).digest('hex');
    const started = await http.authAction(
      request({ intent: 'existing' }, { cookie: cookies(draft) }),
      'google',
    );
    expect(started.status).toBe(200);
    expect(
      started.headers
        .getSetCookie()
        .some((entry) => entry.includes('Max-Age=0')),
    ).toBe(true);
    const { url } = z.object({ url: z.url() }).parse(await started.json());
    const callback = google.authorize(url, {
      email: googleEmail,
      email_verified: true,
      sub: googleEmail,
    });
    const signed = await http.authCallback(
      new Request(callback, { headers: { cookie: cookies(started) } }),
    );
    expect(signed.headers.get('location')).toBe(
      origin + '/onboarding/complete?via=google',
    );
    const completed = await http.complete(
      request({}, { cookie: cookies(signed) }),
    );
    expect(await completed.json()).toEqual({
      choices: defaultChoices(),
      channel: 'off',
      savedDraft: false,
      publicVapidKey: null,
      emailAvailable: true,
    });
  } finally {
    vi.unstubAllGlobals();
    if (draftHash)
      await db
        .delete(onboardingDrafts)
        .where(eq(onboardingDrafts.tokenHash, draftHash));
  }
});
