import { z } from 'zod';
import { writeFeedId } from '../../../../modules/feeds/repository';
import { signFeedId } from '../../../../modules/feeds/token';
import {
  notificationBody,
  notificationResponse,
  notificationSession,
} from '../../../../modules/reminders/http';
import { getDb } from '../../../../server/db/client';
import { readShellEnv, requireFeatureEnv } from '../../../../server/env/schema';

export const runtime = 'nodejs';
const input = z.strictObject({ action: z.enum(['open', 'rotate']) });

export async function POST(request: Request) {
  const { appOrigin, databaseUrl } = readShellEnv(process.env);
  try {
    const session = await notificationSession(request, appOrigin);
    if (!session) return notificationResponse({ code: 'forbidden' }, 403);
    const parsed = input.safeParse(
      await notificationBody(request).catch(() => null),
    );
    if (!parsed.success)
      return notificationResponse({ code: 'invalid_input' }, 400);

    const { CALENDAR_FEED_SECRET } = requireFeatureEnv('feed', process.env);
    const id = await getDb(databaseUrl).transaction((tx) =>
      writeFeedId(tx, session.user.id, parsed.data.action, new Date()),
    );
    if (!id) return notificationResponse({ code: 'missing_choices' }, 409);
    const url = new URL(
      '/cal/' + signFeedId(id, CALENDAR_FEED_SECRET) + '.ics',
      appOrigin,
    );
    return notificationResponse({
      appleUrl: 'webcal://' + url.host + url.pathname,
      copyUrl: url.href,
    });
  } catch {
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
