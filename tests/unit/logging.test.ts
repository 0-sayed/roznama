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
});
