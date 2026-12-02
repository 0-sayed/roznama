import { lockDeliveryWrites } from '../reminders/gate';
import {
  pushInstallationCookie,
  signOutInstallationId,
} from '../reminders/installation-cookie';
import { retireOwnedPush } from '../reminders/subscriptions';
import { requireSession } from './guards';
import { optionalPushEnv } from '../reminders/push-env';
import { z } from 'zod';
import { getDb } from '../../server/db/client';
import { optionalAuthProvider, readShellEnv } from '../../server/env/schema';
import { logger } from '../../server/logging';
import { choicesSchema } from '../preferences/choices';
import {
  createOnboardingDrafts,
  draftLifetimeSeconds,
  InvalidOnboardingDraft,
} from '../preferences/onboarding-draft';
import { emailAddress } from './identity';
import { assertSameOrigin } from './origin';
import { clientIp, createOtpRateLimiter } from './otp-rate-limit';
import { createRoznamaAuth, getRoznamaAuth } from './server';

const intent = z.enum(['setup', 'existing']);
const googleInput = z.strictObject({ intent });
const codeRequest = z.strictObject({ email: emailAddress });
const verifyInput = codeRequest.extend({
  code: z.string().regex(/^\d{6}$/),
  intent,
});
const stageInput = z.strictObject({ choices: choicesSchema });
const emptyInput = z.strictObject({});
const authFailed = { error: 'auth_failed' };
const badInput = { error: 'invalid_input' };
const accepted = { accepted: true };
const providerOff = { error: 'provider_unavailable' };

function json(body: unknown, status = 200, cookies?: Headers) {
  const response = Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
  for (const cookie of cookies?.getSetCookie() ?? []) {
    response.headers.append('Set-Cookie', cookie);
  }
  return response;
}

async function body(request: Request): Promise<unknown> {
  if (
    !request.headers
      .get('content-type')
      ?.split(';')[0]
      ?.match(/^application\/json$/i)
  ) {
    return undefined;
  }
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  try {
    const chunks = [];
    let length = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.length;
      if (length > 4096) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(next.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}

export function onboardingDraftCookieName(origin: string) {
  return origin.startsWith('https:') ? '__Host-roznama-draft' : 'roznama-draft';
}

function draftCookie(request: Request, origin: string) {
  const prefix = onboardingDraftCookieName(origin) + '=';
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix))
    ?.slice(prefix.length);
}

function setDraftCookie(
  headers: Headers,
  origin: string,
  value: string,
  maxAge: number,
) {
  const secure = origin.startsWith('https:') ? '; Secure' : '';
  headers.append(
    'Set-Cookie',
    onboardingDraftCookieName(origin) +
      '=' +
      value +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      String(maxAge) +
      secure,
  );
}

export function createOnboardingHttp({
  db,
  origin,
  auth,
  secret,
  googleEnabled,
  emailEnabled,
  publicVapidKey = null,
  localIp = true,
}: {
  db: ReturnType<typeof getDb>;
  origin: string;
  auth?: ReturnType<typeof createRoznamaAuth>;
  secret?: string;
  googleEnabled: boolean;
  emailEnabled: boolean;
  publicVapidKey?: string | null;
  localIp?: boolean;
}) {
  const drafts = createOnboardingDrafts(db);
  const limiter = createOtpRateLimiter(db, secret);
  const googleReturn = origin + '/onboarding/complete?via=google';
  const googleError = origin + '/sign-in?status=error';

  async function startGoogle(request: Request, input: unknown) {
    const parsed = googleInput.safeParse(input);
    if (!parsed.success) return json(badInput, 400);
    if (!auth || !googleEnabled) return json(providerOff, 503);
    const response = await auth.api.signInSocial({
      headers: request.headers,
      body: {
        provider: 'google',
        callbackURL: googleReturn,
        errorCallbackURL: googleError,
        disableRedirect: true,
      },
      asResponse: true,
    });
    const result = z
      .object({ url: z.string() })
      .safeParse(await response.json());
    const target = result.success ? URL.parse(result.data.url) : null;
    if (
      !response.ok ||
      target?.origin !== 'https://accounts.google.com' ||
      target.pathname !== '/o/oauth2/v2/auth'
    )
      return json(authFailed, 400);
    const output = json({ url: target.href }, 200, response.headers);
    if (parsed.data.intent === 'existing')
      setDraftCookie(output.headers, origin, '', 0);
    return output;
  }

  async function sendCode(request: Request, input: unknown) {
    const parsed = codeRequest.safeParse(input);
    if (!parsed.success) return json(badInput, 400);
    if (!auth || !emailEnabled || !secret) return json(providerOff, 503);
    const ip = clientIp(request.headers, localIp);
    if (ip && (await limiter.reserveOtpSend(parsed.data.email, ip))) {
      await auth.api.sendVerificationOTP({
        headers: request.headers,
        body: { email: parsed.data.email, type: 'sign-in' },
        asResponse: true,
      });
    }
    return json(accepted, 202);
  }

  async function verifyCode(request: Request, input: unknown) {
    const parsed = verifyInput.safeParse(input);
    if (!parsed.success) return json(authFailed, 400);
    if (!auth || !emailEnabled) return json(providerOff, 503);
    const response = await auth.api.signInEmailOTP({
      headers: request.headers,
      body: { email: parsed.data.email, otp: parsed.data.code },
      asResponse: true,
    });
    if (!response.ok) return json(authFailed, 400);
    const output = json({ success: true }, 200, response.headers);
    if (parsed.data.intent === 'existing')
      setDraftCookie(output.headers, origin, '', 0);
    return output;
  }

  return {
    async authAction(request: Request, action: string) {
      if (!assertSameOrigin(request, origin)) return json(authFailed, 403);
      const input = await body(request);
      try {
        if (action === 'google') return await startGoogle(request, input);
        if (action === 'request-code') return await sendCode(request, input);
        if (action === 'verify-code') return await verifyCode(request, input);
        return json({ error: 'not_found' }, 404);
      } catch {
        logger.warn(
          { event: 'auth.onboarding_failure' },
          'Onboarding authentication failed',
        );
        if (action === 'request-code' && codeRequest.safeParse(input).success)
          return json(accepted, 202);
        return json(authFailed, 400);
      }
    },

    async authSignOut(request: Request) {
      if (!assertSameOrigin(request, origin)) return json(authFailed, 403);
      if (!auth) return json(authFailed, 503);
      try {
        const installation = await signOutInstallationId(request, origin);
        if (installation) {
          const session = await requireSession(request.headers, auth);
          if (session) {
            await db.transaction(async (tx) => {
              await lockDeliveryWrites(tx);
              await retireOwnedPush(tx, session.user.id, installation);
            });
          }
        }
        const response = await auth.api.signOut({
          headers: request.headers,
          asResponse: true,
        });
        if (!response.ok)
          return json(authFailed, response.status, response.headers);
        const headers = new Headers({
          'Cache-Control': 'no-store',
          Location: '/',
        });
        for (const cookie of response.headers.getSetCookie()) {
          headers.append('Set-Cookie', cookie);
        }
        headers.append('Set-Cookie', pushInstallationCookie(origin, ''));
        return new Response(null, { status: 303, headers });
      } catch {
        return json(authFailed, 503);
      }
    },

    async authCallback(request: Request) {
      if (
        request.method !== 'GET' ||
        new URL(request.url).pathname !== '/api/auth/callback/google'
      ) {
        return json({ error: 'not_found' }, 404);
      }
      const headers = new Headers({
        'Cache-Control': 'no-store',
        Location: googleError,
      });
      if (auth && googleEnabled) {
        try {
          const response = await auth.handler(request);
          if (response.headers.get('location') === googleReturn) {
            headers.set('Location', googleReturn);
          }
          for (const cookie of response.headers.getSetCookie())
            headers.append('Set-Cookie', cookie);
        } catch {
          logger.warn(
            { event: 'auth.google_callback_failure' },
            'Google callback failed',
          );
        }
      }
      return new Response(null, { status: 303, headers });
    },

    async stage(request: Request) {
      if (!assertSameOrigin(request, origin)) return json(authFailed, 403);
      const parsed = stageInput.safeParse(await body(request));
      if (!parsed.success) return json(badInput, 400);
      const ip = clientIp(request.headers, localIp);
      if (!ip || !(await limiter.reserveDraftStage(ip))) {
        return json(authFailed, 429);
      }
      const token = await drafts.stageDraft(parsed.data.choices);
      const response = json({ success: true });
      setDraftCookie(response.headers, origin, token, draftLifetimeSeconds);
      return response;
    },

    async complete(request: Request) {
      if (!assertSameOrigin(request, origin)) return json(authFailed, 403);
      if (!emptyInput.safeParse(await body(request)).success)
        return json(badInput, 400);
      const session = await auth?.api.getSession({ headers: request.headers });
      if (!session?.user.emailVerified) return json(authFailed, 401);
      const token = draftCookie(request, origin);
      try {
        const saved = await drafts.finalizeChoices(session.user.id, token);
        const response = json({
          ...saved,
          savedDraft: token !== undefined,
          publicVapidKey,
          emailAvailable: emailEnabled,
        });
        if (token !== undefined)
          setDraftCookie(response.headers, origin, '', 0);
        return response;
      } catch (error) {
        if (!(error instanceof InvalidOnboardingDraft)) throw error;
        const response = json({ error: 'draft_expired' }, 409);
        setDraftCookie(response.headers, origin, '', 0);
        return response;
      }
    },
  };
}

export function getOnboardingHttp() {
  const env = readShellEnv(process.env);
  const google = optionalAuthProvider('google', process.env);
  const email = optionalAuthProvider('email', process.env);
  let publicVapidKey: string | null = null;
  try {
    publicVapidKey = optionalPushEnv(process.env)?.publicKey ?? null;
  } catch {
    logger.warn(
      { event: 'notifications.push_config_invalid' },
      'Push configuration is invalid',
    );
  }
  return createOnboardingHttp({
    db: getDb(env.databaseUrl),
    origin: env.appOrigin,
    auth: getRoznamaAuth(),
    secret: email?.BETTER_AUTH_SECRET ?? google?.BETTER_AUTH_SECRET,
    googleEnabled: !!google,
    emailEnabled: !!email,
    publicVapidKey,
    localIp: process.env.NODE_ENV !== 'production',
  });
}
