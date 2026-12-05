import { isIPv4 } from 'node:net';
import { z } from 'zod';

export interface ShellEnv {
  databaseUrl: string;
  appOrigin: string;
  authOrigin: string;
  timeZone: 'Asia/Riyadh';
}

type EnvInput = Readonly<Record<string, string | undefined>>;

function asOrigin(value: string): string | undefined {
  const url = URL.parse(value);
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    return undefined;
  }
  const loopback =
    url.hostname === 'localhost' ||
    (isIPv4(url.hostname) && url.hostname.startsWith('127.')) ||
    url.hostname === '[::1]';
  return url.protocol === 'https:' || (url.protocol === 'http:' && loopback)
    ? url.origin
    : undefined;
}

const origin = z
  .string()
  .trim()
  .refine((value) => asOrigin(value) !== undefined)
  .transform((value) => new URL(value).origin);

const shellSchema = z.object({
  DATABASE_URL: z
    .string()
    .trim()
    .refine((value) => {
      const url = URL.parse(value);
      return Boolean(
        url?.hostname &&
        (url.protocol === 'postgresql:' || url.protocol === 'postgres:') &&
        url.pathname.length > 1,
      );
    }),
  APP_ORIGIN: origin,
  BETTER_AUTH_URL: origin,
  TZ: z.literal('Asia/Riyadh'),
});

export function readShellEnv(input: EnvInput): ShellEnv {
  const result = shellSchema.safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid environment: ${result.error.issues.map(({ path }) => path.join('.')).join(', ')}`,
    );
  }
  const { DATABASE_URL, APP_ORIGIN, BETTER_AUTH_URL, TZ } = result.data;
  if (APP_ORIGIN !== BETTER_AUTH_URL) {
    throw new Error('BETTER_AUTH_URL must match APP_ORIGIN');
  }
  return {
    databaseUrl: DATABASE_URL,
    appOrigin: APP_ORIGIN,
    authOrigin: BETTER_AUTH_URL,
    timeZone: TZ,
  };
}

const groups = {
  google: ['BETTER_AUTH_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  email: [
    'BETTER_AUTH_SECRET',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASSWORD',
    'SMTP_FROM',
  ],
  push: ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'],
  admin: ['ADMIN_EMAIL_ALLOWLIST'],
  feed: ['CALENDAR_FEED_SECRET'],
  source: ['SOURCE_USER_AGENT'],
  backup: ['BACKUP_DESTINATION'],
} as const;

type Feature = keyof typeof groups;

export function requireFeatureEnv<F extends Feature>(
  feature: F,
  input: EnvInput,
): Readonly<Record<(typeof groups)[F][number], string>> {
  const values: Record<string, string> = {};
  const invalid: string[] = [];
  for (const key of groups[feature]) {
    const value = input[key]?.trim();
    if (
      !value ||
      (key === 'SMTP_PORT' &&
        (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535))
    ) {
      invalid.push(key);
    } else {
      values[key] = value;
    }
  }
  if (invalid.length)
    throw new Error(`Invalid environment: ${invalid.join(', ')}`);
  return values as Record<(typeof groups)[F][number], string>;
}

export function optionalAuthProvider<F extends 'google' | 'email'>(
  feature: F,
  input: EnvInput,
) {
  if (
    feature === 'google' &&
    (!input.GOOGLE_CLIENT_ID?.trim() || !input.GOOGLE_CLIENT_SECRET?.trim())
  ) {
    return undefined;
  }
  if (
    !groups[feature].some(
      (key) => key !== 'BETTER_AUTH_SECRET' && input[key]?.trim(),
    )
  ) {
    return undefined;
  }
  return requireFeatureEnv(feature, input);
}
