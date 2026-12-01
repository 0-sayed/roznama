import { requireAdmin } from '@/modules/auth/guards';
import { readDispatchHealth } from '@/modules/reminders/health';
import { notificationResponse } from '@/modules/reminders/http';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  if (!(await requireAdmin(request.headers)))
    return notificationResponse({ code: 'forbidden' }, 403);
  const { databaseUrl } = readShellEnv(process.env);
  return notificationResponse(await readDispatchHealth(getDb(databaseUrl)));
}
