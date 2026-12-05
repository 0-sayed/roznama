import { requireSettingsOwner } from '@/modules/preferences/settings-owner';
import { SettingsView } from '@/modules/preferences/ui/settings-view';
import { optionalPushEnv } from '@/modules/reminders/push-env';
import { optionalAuthProvider } from '@/server/env/schema';
import { logger, safeFailure } from '@/server/logging';
import { settingsCopy } from '../../modules/preferences/ui/settings-copy';

function settingsPushKey() {
  try {
    return optionalPushEnv(process.env)?.publicKey;
  } catch (error) {
    logger.warn(
      { event: 'settings.push_unavailable', ...safeFailure(error) },
      'Settings push configuration unavailable',
    );
    return undefined;
  }
}

export const metadata = { title: settingsCopy.title };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; sheet?: string }>;
}) {
  const { email, preferences } = await requireSettingsOwner();
  const { saved, sheet } = await searchParams;
  return (
    <SettingsView
      choices={preferences.choices}
      email={email}
      channel={preferences.channel}
      publicVapidKey={settingsPushKey()}
      emailAvailable={Boolean(optionalAuthProvider('email', process.env))}
      feedAvailable={Boolean(process.env.CALENDAR_FEED_SECRET?.trim())}
      initialSheet={
        sheet === 'subscription' || sheet === 'delete' || sheet === 'channel'
          ? sheet
          : undefined
      }
      remindersSaved={saved === 'reminders'}
    />
  );
}
