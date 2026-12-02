import { getCookies } from 'better-auth/cookies';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteAccountWhenIdle } from '../../../../modules/auth/delete-account';
import { requireSession } from '../../../../modules/auth/guards';
import { assertSameOrigin } from '../../../../modules/auth/origin';
import { getRoznamaAuth } from '../../../../modules/auth/server';
import {
  notificationBody,
  notificationResponse,
} from '../../../../modules/reminders/http';
import { getPool } from '../../../../server/db/client';
import { readShellEnv } from '../../../../server/env/schema';

export const runtime = 'nodejs';
const input = z.strictObject({ confirmed: z.literal(true) });

export async function POST(request: Request) {
  const { appOrigin, databaseUrl } = readShellEnv(process.env);
  if (!assertSameOrigin(request, appOrigin))
    return notificationResponse({ code: 'forbidden' }, 403);
  try {
    const auth = getRoznamaAuth();
    const session = auth && (await requireSession(request.headers, auth));
    if (!auth || !session)
      return notificationResponse({ code: 'forbidden' }, 403);
    const parsed = input.safeParse(
      await notificationBody(request).catch(() => null),
    );
    if (!parsed.success)
      return notificationResponse({ code: 'invalid_input' }, 400);

    const response = NextResponse.json(
      { deleted: true },
      { headers: { 'cache-control': 'private, no-store' } },
    );
    for (const cookie of Object.values(getCookies(auth.options))) {
      const { sameSite, ...attributes } = cookie.attributes;
      const policy = sameSite.toLowerCase();
      response.cookies.set(cookie.name, '', {
        ...attributes,
        sameSite: policy === 'strict' || policy === 'none' ? policy : 'lax',
        expires: new Date(0),
        maxAge: 0,
      });
    }

    const deleted = await deleteAccountWhenIdle(
      getPool(databaseUrl),
      session.user.id,
    );
    return deleted
      ? response
      : notificationResponse({ code: 'forbidden' }, 403);
  } catch {
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
