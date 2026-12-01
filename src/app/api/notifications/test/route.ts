import { z } from 'zod';
import {
  notificationBody,
  notificationResponse,
  notificationSession,
} from '@/modules/reminders/http';
import { createPushSender } from '@/modules/reminders/push';
import { optionalPushEnv } from '@/modules/reminders/push-env';
import { sendTestNotification } from '@/modules/reminders/test-notification';
import { getPool } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const runtime = 'nodejs';
const input = z.strictObject({ requestId: z.uuid(), installationId: z.uuid() });
export async function POST(request: Request) {
  const { databaseUrl, appOrigin } = readShellEnv(process.env);
  const session = await notificationSession(request, appOrigin);
  if (!session) return notificationResponse({ code: 'forbidden' }, 403);
  let parameters: z.infer<typeof input>;
  try {
    parameters = input.parse(await notificationBody(request));
  } catch {
    return notificationResponse({ code: 'invalid_input' }, 400);
  }
  try {
    const config = optionalPushEnv(process.env);
    if (!config) return notificationResponse({ status: 'unavailable' }, 503);
    const status = await sendTestNotification(
      {
        pool: getPool(databaseUrl),
        origin: appOrigin,
        clock: () => new Date(),
        push: createPushSender(config),
      },
      session.user.id,
      parameters,
    );
    return notificationResponse(
      { status },
      status === 'limited' ? 429 : status === 'unavailable' ? 403 : 200,
    );
  } catch {
    return notificationResponse({ status: 'unavailable' }, 503);
  }
}
