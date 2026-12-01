import { describe, expect, it } from 'vitest';
import { clientIp } from '../../src/modules/auth/otp-rate-limit';
import { optionalAuthProvider } from '../../src/server/env/schema';
import { isAdmin, parseAdminAllowlist } from '../../src/modules/auth/guards';
import { assertSameOrigin, authOrigin } from '../../src/modules/auth/origin';

describe('onboarding authentication policy', () => {
  it('requires a complete provider group only when provider-specific settings exist', () => {
    const secret = { BETTER_AUTH_SECRET: 'fixture-secret'.repeat(3) };
    const google = {
      ...secret,
      GOOGLE_CLIENT_ID: 'fixture',
      GOOGLE_CLIENT_SECRET: 'fixture',
    };
    const smtp = {
      ...secret,
      SMTP_HOST: 'localhost',
      SMTP_PORT: '2525',
      SMTP_USER: 'fixture',
      SMTP_PASSWORD: 'fixture',
      SMTP_FROM: 'mail@example.test',
    };
    expect(optionalAuthProvider('google', smtp)).toBeUndefined();
    expect(optionalAuthProvider('email', google)).toBeUndefined();
    expect(optionalAuthProvider('google', google)).toEqual(google);
    expect(optionalAuthProvider('email', smtp)).toEqual(smtp);
    expect(optionalAuthProvider('google', secret)).toBeUndefined();
    expect(() =>
      optionalAuthProvider('google', { GOOGLE_CLIENT_ID: 'sensitive' }),
    ).toThrow('Invalid environment: BETTER_AUTH_SECRET, GOOGLE_CLIENT_SECRET');
  });

  it('accepts only the configured mutation origin and loopback HTTP', () => {
    const allowed = 'http://127.0.0.1:3361';
    const request = (origin?: string) =>
      new Request(allowed, { headers: origin ? { origin } : {} });
    expect(assertSameOrigin(request(allowed), allowed)).toBe(true);
    for (const origin of [
      undefined,
      allowed + '/',
      'null',
      'http://127.0.0.1:3362',
      'https://evil.example',
    ]) {
      expect(assertSameOrigin(request(origin), allowed)).toBe(false);
    }
    expect(authOrigin(allowed)).toBe(allowed);
    expect(() => authOrigin('http://example.test')).toThrow();
    expect(() => authOrigin('https://example.test/extra')).toThrow();
  });

  it('requires verified exact admin membership and fails closed for malformed lists', () => {
    const session = {
      user: { email: 'ADMIN@example.test', emailVerified: true },
    };
    const allowlist = parseAdminAllowlist(
      ' editor@example.test, admin@EXAMPLE.test ',
    );
    expect(isAdmin(session, allowlist)).toBe(true);
    expect(isAdmin(null, allowlist)).toBe(false);
    expect(
      isAdmin({ user: { ...session.user, emailVerified: false } }, allowlist),
    ).toBe(false);
    expect(
      isAdmin(
        { user: { ...session.user, email: 'fakeadmin@example.test' } },
        allowlist,
      ),
    ).toBe(false);
    expect(isAdmin(session, parseAdminAllowlist())).toBe(false);
    expect(
      isAdmin(session, parseAdminAllowlist('admin@example.test, nope')),
    ).toBe(false);
  });
});

it('trusts one proxy address and normalizes equivalent IP literals', () => {
  const a = new Headers({ 'x-roznama-client-ip': '::ffff:192.0.2.10' });
  expect(clientIp(a, false)).toBe('192.0.2.10');
  expect(
    clientIp(new Headers({ 'x-roznama-client-ip': '2001:0db8::01' }), false),
  ).toBe('2001:db8::1');
  expect(
    clientIp(new Headers({ 'x-roznama-client-ip': '1.2.3.4, 5.6.7.8' }), false),
  ).toBeUndefined();
  expect(
    clientIp(new Headers({ 'x-forwarded-for': '192.0.2.10' }), false),
  ).toBeUndefined();
  expect(clientIp(new Headers(), true)).toBe('127.0.0.1');
});
