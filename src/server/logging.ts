import { randomUUID } from 'node:crypto';
import pino, { type DestinationStream, type Logger } from 'pino';

const sensitiveFields = new Set([
  'authorization',
  'cookie',
  'password',
  'secret',
  'token',
  'databaseUrl',
  'otp',
  'OTP',
  'endpoint',
  'pushEndpoint',
  'p256dh',
  'auth',
  'privateKey',
  'feedUrl',
  'feedToken',
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'PGPASSWORD',
  'BETTER_AUTH_SECRET',
  'GOOGLE_CLIENT_SECRET',
  'SMTP_PASSWORD',
  'VAPID_PRIVATE_KEY',
  'CALENDAR_FEED_SECRET',
  'BACKUP_DESTINATION',
]);

export function requestId(header: string | null): string {
  return header && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(header)
    ? header
    : randomUUID();
}

export function createLogger(destination?: DestinationStream): Logger {
  return pino(
    {
      base: null,
      hooks: {
        streamWrite(line) {
          // Redact the emitted JSON, including child bindings and serialized values.
          const payload: unknown = JSON.parse(line);
          return (
            JSON.stringify(payload, (key, value: unknown) =>
              sensitiveFields.has(key) ? '[REDACTED]' : value,
            ) + '\n'
          );
        },
      },
    },
    destination,
  );
}

export const logger = createLogger();

const connectionErrors = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
]);

export function safeFailure(error: unknown): { kind: string } {
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    connectionErrors.has(error.code)
  ) {
    return { kind: 'database-unavailable' };
  }
  return { kind: 'unexpected' };
}
