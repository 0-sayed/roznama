import configureNext from '../../next.config';
import { describe, expect, it } from 'vitest';
import { createLogger, requestId, safeFailure } from '../../src/server/logging';

describe('requestId', () => {
  it('preserves a valid header and replaces invalid or merged headers', () => {
    expect(requestId('abc_123')).toBe('abc_123');
    for (const value of [null, '', 'foo, bar', 'x'.repeat(65)]) {
      expect(requestId(value)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});

describe('structured logs', () => {
  it('logs safe error categories without the message or stack', () => {
    const fixture = Object.assign(new Error('synthetic-secret'), {
      code: 'ECONNREFUSED',
    });
    expect(safeFailure(fixture)).toEqual({ kind: 'database-unavailable' });
    expect(safeFailure(new Error('synthetic-secret'))).toEqual({
      kind: 'unexpected',
    });
  });

  it('redacts credentials, OTP, push material and feed links', () => {
    const lines: string[] = [];
    const log = createLogger({
      write: (line) => {
        lines.push(line);
      },
    });
    log.info(
      {
        OTP: 'synthetic-otp',
        password: 'synthetic-password',
        nested: { endpoint: 'synthetic-endpoint', p256dh: 'synthetic-key' },
        body: { feedUrl: 'synthetic-feed', feedToken: 'synthetic-token' },
        env: { DATABASE_URL: 'synthetic-database' },
      },
      'redaction check',
    );
    const [line = ''] = lines;
    expect(JSON.parse(line)).toMatchObject({
      OTP: '[REDACTED]',
      password: '[REDACTED]',
      nested: { endpoint: '[REDACTED]', p256dh: '[REDACTED]' },
      body: { feedUrl: '[REDACTED]', feedToken: '[REDACTED]' },
      env: { DATABASE_URL: '[REDACTED]' },
    });
    expect(line).not.toContain('synthetic-');
  });

  it('redacts deeply nested fields in emitted objects and child bindings', () => {
    const lines: string[] = [];
    const log = createLogger({
      write: (line) => {
        lines.push(line);
      },
    });
    const payload = {
      event: {
        data: [{ delivery: { keys: { auth: 'synthetic-deep-auth' } } }],
      },
    };
    const binding = {
      first: { second: { third: { token: 'synthetic-deep-token' } } },
    };
    log.child({ binding }).info(payload, 'deep redaction check');

    const [line = ''] = lines;
    expect(line).not.toContain('synthetic-deep-');
    expect(JSON.parse(line)).toMatchObject({
      binding: { first: { second: { third: { token: '[REDACTED]' } } } },
      event: { data: [{ delivery: { keys: { auth: '[REDACTED]' } } }] },
      msg: 'deep redaction check',
    });
    expect(payload.event.data[0]?.delivery.keys.auth).toBe(
      'synthetic-deep-auth',
    );
  });
});

it('redacts_feed_fields_and_ignores_bearer_paths', () => {
  const rows: string[] = [];
  const log = createLogger({
    write: (line) => {
      rows.push(line);
    },
  });
  log
    .child({ feedUrl: 'fixture-sensitive-a' })
    .info({ nested: { feedToken: 'fixture-sensitive-b' } }, 'feed');
  expect(rows.join('')).not.toContain('fixture-sensitive-');
  expect(rows.join('')).toContain('[REDACTED]');
  const config = configureNext('phase-development-server').logging;
  const incoming = config && config.incomingRequests;
  const ignored = typeof incoming === 'object' ? (incoming.ignore ?? []) : [];
  expect(
    ignored.some((pattern) =>
      pattern.test('/cal/synthetic-canary.ics?slot=dev'),
    ),
  ).toBe(true);
  expect(ignored.some((pattern) => pattern.test('/calendar'))).toBe(false);
});
