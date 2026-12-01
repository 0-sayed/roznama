import { requireAdmin } from '@/modules/auth/guards';
import { readDispatchHealth } from '@/modules/reminders/health';
import { notificationResponse } from '@/modules/reminders/http';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';
import { logger } from '@/server/logging';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  try {
    if (!(await requireAdmin(request.headers)))
      return notificationResponse({ code: 'forbidden' }, 403);
    const { databaseUrl } = readShellEnv(process.env);
    return notificationResponse(await readDispatchHealth(getDb(databaseUrl)));
  } catch {
    logger.warn(
      { event: 'notifications.health_unavailable' },
      'Dispatch health read failed',
    );
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
