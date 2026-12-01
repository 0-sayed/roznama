import { z } from 'zod';
import { readForeground } from '@/modules/reminders/foreground';
import {
  notificationResponse,
  notificationSession,
} from '@/modules/reminders/http';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  const { databaseUrl, appOrigin } = readShellEnv(process.env);
  const session = await notificationSession(request, appOrigin);
  if (!session) return notificationResponse({ code: 'forbidden' }, 403);
  const query = new URL(request.url).searchParams;
  const installationId = z.uuid().safeParse(query.get('installationId'));
  const after = query.get('after');
  if (!installationId.success || !after)
    return notificationResponse({ code: 'invalid_input' }, 400);
  try {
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
  } catch {
    return notificationResponse({ code: 'unavailable' }, 400);
  }
}
