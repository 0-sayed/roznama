import { z } from 'zod';
import { writeReminderChannel } from '@/modules/preferences/writes';
import {
  notificationBody,
  notificationResponse,
  notificationSession,
} from '@/modules/reminders/http';
import { getDb } from '@/server/db/client';
import { optionalAuthProvider, readShellEnv } from '@/server/env/schema';

export const runtime = 'nodejs';
const input = z.strictObject({ channel: z.enum(['email', 'off']) });

export async function POST(request: Request) {
  const { appOrigin, databaseUrl } = readShellEnv(process.env);
  const session = await notificationSession(request, appOrigin);
  if (!session) return notificationResponse({ code: 'forbidden' }, 403);
  let channel: 'email' | 'off';
  try {
    ({ channel } = input.parse(await notificationBody(request)));
  } catch {
    return notificationResponse({ code: 'invalid_input' }, 400);
  }
  try {
    if (channel === 'email' && !optionalAuthProvider('email', process.env))
      return notificationResponse({ code: 'unavailable' }, 503);
    await getDb(databaseUrl).transaction((tx) =>
      writeReminderChannel(tx, session.user.id, channel, new Date()),
    );
    return notificationResponse({ channel });
  } catch {
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
