import { describe, expect, it } from 'vitest';
import { readShellEnv, requireFeatureEnv } from '../../src/server/env/schema';

const base = {
  DATABASE_URL: 'postgresql://127.0.0.1:15454/roznama',
  APP_ORIGIN: 'http://127.0.0.1:3061',
  BETTER_AUTH_URL: 'http://127.0.0.1:3061/',
  TZ: 'Asia/Riyadh',
};

describe('readShellEnv', () => {
  it('requires the database, both origins and Riyadh time', () => {
    expect(() => readShellEnv({})).toThrow('DATABASE_URL');
    expect(() => readShellEnv({ ...base, TZ: 'UTC' })).toThrow('TZ');
  });

  it('accepts loopback HTTP and normalizes the origin', () => {
    expect(readShellEnv(base)).toEqual({
      databaseUrl: base.DATABASE_URL,
      appOrigin: base.APP_ORIGIN,
      authOrigin: base.APP_ORIGIN,
      timeZone: 'Asia/Riyadh',
    });
  });

  it('accepts matching HTTPS without provider credentials', () => {
    const origin = 'https://roznama.example';
    expect(
      readShellEnv({ ...base, APP_ORIGIN: origin, BETTER_AUTH_URL: origin })
        .appOrigin,
    ).toBe(origin);
  });

  it('rejects mismatched origins, paths, and HTTP off loopback', () => {
    expect(() =>
      readShellEnv({ ...base, BETTER_AUTH_URL: 'https://other.example' }),
    ).toThrow('BETTER_AUTH_URL');
    expect(() =>
      readShellEnv({ ...base, APP_ORIGIN: 'http://127.0.0.1:3061/callback' }),
    ).toThrow('APP_ORIGIN');
    expect(() =>
      readShellEnv({ ...base, APP_ORIGIN: 'http://roznama.example' }),
    ).toThrow('APP_ORIGIN');
    expect(() =>
      readShellEnv({ ...base, APP_ORIGIN: 'http://127.example' }),
    ).toThrow('APP_ORIGIN');
  });

  it('does not echo invalid values', () => {
    const sensitive = 'sensitive-fixture';
    expect(() => readShellEnv({ ...base, DATABASE_URL: sensitive })).toThrow(
      'DATABASE_URL',
    );
    expect(() =>
      readShellEnv({ ...base, DATABASE_URL: sensitive }),
    ).not.toThrow(sensitive);
  });
});

describe('requireFeatureEnv', () => {
  it('requires complete groups only when requested', () => {
    expect(() =>
      requireFeatureEnv('google', { GOOGLE_CLIENT_ID: 'fixture' }),
    ).toThrow('GOOGLE_CLIENT_SECRET');
    expect(() => requireFeatureEnv('push', { VAPID_PUBLIC_KEY: ' ' })).toThrow(
      'VAPID_PUBLIC_KEY',
    );
    expect(
      requireFeatureEnv('source', { SOURCE_USER_AGENT: 'Roznama fixture' }),
    ).toEqual({
      SOURCE_USER_AGENT: 'Roznama fixture',
    });
  });

  it('rejects an SMTP port outside the TCP range', () => {
    expect(() =>
      requireFeatureEnv('email', {
        BETTER_AUTH_SECRET: 'fixture',
        SMTP_HOST: 'localhost',
        SMTP_PORT: '65536',
        SMTP_USER: 'fixture',
        SMTP_PASSWORD: 'fixture',
        SMTP_FROM: 'fixture@example.test',
      }),
    ).toThrow('SMTP_PORT');
  });
});
