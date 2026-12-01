import { z } from 'zod';
import {
  InvalidForegroundCursor,
  readForeground,
} from '@/modules/reminders/foreground';
import {
  notificationResponse,
  notificationSession,
} from '@/modules/reminders/http';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';
import { logger } from '@/server/logging';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const installationId = z.uuid().safeParse(query.get('installationId'));
  const after = query.get('after');
  if (!installationId.success || !after)
    return notificationResponse({ code: 'invalid_input' }, 400);
  try {
    const { databaseUrl, appOrigin } = readShellEnv(process.env);
    const session = await notificationSession(request, appOrigin);
    if (!session) return notificationResponse({ code: 'forbidden' }, 403);
    const result = await readForeground(getDb(databaseUrl), {
      userId: session.user.id,
      installationId: installationId.data,
      after,
      now: new Date(),
      origin: appOrigin,
    });
    return result
      ? notificationResponse(result)
      : notificationResponse({ code: 'forbidden' }, 403);
  } catch (error) {
    if (error instanceof InvalidForegroundCursor)
      return notificationResponse({ code: 'invalid_input' }, 400);
    logger.warn(
      { event: 'notifications.foreground_unavailable' },
      'Foreground notification read failed',
    );
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
