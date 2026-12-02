import { z } from 'zod';
import {
  saveSettings,
  settingsPatchSchema,
} from '../../../../modules/preferences/settings';
import {
  notificationBody,
  notificationResponse,
  notificationSession,
} from '../../../../modules/reminders/http';
import { getDb } from '../../../../server/db/client';
import { readShellEnv } from '../../../../server/env/schema';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const { appOrigin, databaseUrl } = readShellEnv(process.env);
  try {
    const session = await notificationSession(request, appOrigin);
    if (!session) return notificationResponse({ code: 'forbidden' }, 403);
    const input = settingsPatchSchema.parse(
      await notificationBody(request).catch(() => null),
    );
    const saved = await getDb(databaseUrl).transaction((tx) =>
      saveSettings(tx, session.user.id, input, new Date()),
    );
    return saved === 'saved'
      ? notificationResponse({ saved: true })
      : notificationResponse({ code: 'missing_choices' }, 409);
  } catch (error) {
    if (error instanceof z.ZodError)
      return notificationResponse({ code: 'invalid_input' }, 400);
    return notificationResponse({ code: 'unavailable' }, 503);
  }
}
