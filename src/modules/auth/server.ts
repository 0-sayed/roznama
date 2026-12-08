import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { z } from 'zod';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { getDb } from '../../server/db/client';
import { authSchema } from '../../server/db/schema';
import { optionalAuthProvider, readShellEnv } from '../../server/env/schema';
import { googleProvider } from './google';
import { loginEmailOtp, type LoginCodeTransport } from './email-otp';
import { createSmtpTransport } from './smtp';
import { recordSessionCountry } from './country';
import { authOrigin } from './origin';

export function createRoznamaAuth({
  db,
  origin,
  secret,
  google,
  sendLoginCode,
}: {
  db: ReturnType<typeof getDb>;
  origin: string;
  secret: string;
  google?: Parameters<typeof googleProvider>[0];
  sendLoginCode?: LoginCodeTransport;
}) {
  const baseURL = authOrigin(origin);
  return betterAuth({
    baseURL,
    secret,
    trustedOrigins: [baseURL],
    hooks: {
      before: createAuthMiddleware((context) => {
        if (context.path !== '/sign-in/social') return Promise.resolve();
        const body = z
          .object({
            callbackURL: z.string().optional(),
            errorCallbackURL: z.string().optional(),
            newUserCallbackURL: z.string().optional(),
          })
          .parse(context.body);
        for (const target of [
          body.callbackURL,
          body.errorCallbackURL,
          body.newUserCallbackURL,
        ]) {
          if (
            target !== undefined &&
            (typeof target !== 'string' ||
              URL.parse(target, baseURL)?.origin !== baseURL)
          ) {
            throw new APIError('BAD_REQUEST', {
              message: 'Invalid return origin',
            });
          }
        }
        return Promise.resolve();
      }),
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: authSchema,
      transaction: true,
    }),
    socialProviders: google ? { google: googleProvider(google) } : {},
    plugins: sendLoginCode ? [loginEmailOtp(secret, sendLoginCode)] : [],
    databaseHooks: {
      session: {
        create: { after: (session) => recordSessionCountry(db, session) },
      },
    },
    session: { cookieCache: { enabled: false } },
    account: {
      encryptOAuthTokens: true,
      accountLinking: { trustedProviders: ['google'] },
    },
    advanced: { useSecureCookies: baseURL.startsWith('https:') },
    logger: { disabled: true },
  });
}

let runtime: ReturnType<typeof createRoznamaAuth> | undefined;

export function getRoznamaAuth() {
  if (runtime) return runtime;
  const google = optionalAuthProvider('google', process.env);
  const smtp = optionalAuthProvider('email', process.env);
  const secret = google?.BETTER_AUTH_SECRET ?? smtp?.BETTER_AUTH_SECRET;
  if (!secret) return undefined;
  const env = readShellEnv(process.env);
  runtime = createRoznamaAuth({
    db: getDb(env.databaseUrl),
    origin: env.authOrigin,
    secret,
    google: google && {
      clientId: google.GOOGLE_CLIENT_ID,
      clientSecret: google.GOOGLE_CLIENT_SECRET,
    },
    sendLoginCode: smtp && createSmtpTransport(smtp, env.appOrigin),
  });
  return runtime;
}
