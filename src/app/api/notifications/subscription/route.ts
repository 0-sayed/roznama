import { pushInstallationCookie } from '@/modules/reminders/installation-cookie';
import { writeReminderChannel } from '@/modules/preferences/writes';
import { lockDeliveryWrites } from '@/modules/reminders/gate';
import {
  notificationBody,
  notificationResponse,
  notificationSession,
} from '@/modules/reminders/http';
import {
  parsePushSubscription,
  type PushSubscriptionInput,
} from '@/modules/reminders/push-endpoint';
import { optionalPushEnv } from '@/modules/reminders/push-env';
import {
  PushInstallationLimit,
  registerPush,
} from '@/modules/reminders/subscriptions';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const { appOrigin, databaseUrl } = readShellEnv(process.env);
  const session = await notificationSession(request, appOrigin);
  if (!session) return notificationResponse({ code: 'forbidden' }, 403);
  let input: PushSubscriptionInput;
  try {
    input = parsePushSubscription(await notificationBody(request));
  } catch {
    return notificationResponse({ code: 'invalid_input' }, 400);
  }
  const now = new Date();
  if (input.expiresAt && input.expiresAt <= now)
    return notificationResponse({ code: 'invalid_input' }, 400);
  try {
    if (!optionalPushEnv(process.env))
      return notificationResponse({ code: 'unavailable' }, 503);
    const id = await getDb(databaseUrl).transaction(async (tx) => {
      await lockDeliveryWrites(tx);
      const installation = await registerPush(tx, session.user.id, input, now);
      await writeReminderChannel(tx, session.user.id, 'push', now);
      return installation.id;
    });
    const response = notificationResponse({ id });
    response.headers.append(
      'Set-Cookie',
      pushInstallationCookie(appOrigin, id),
    );
    return response;
  } catch (error) {
    if (error instanceof PushInstallationLimit)
      return notificationResponse({ code: 'installation_limit' }, 409);
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
