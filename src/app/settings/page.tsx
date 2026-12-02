import { requireSettingsOwner } from '@/modules/preferences/settings-owner';
import { SettingsView } from '@/modules/preferences/ui/settings-view';
import { optionalPushEnv } from '@/modules/reminders/push-env';
import { optionalAuthProvider } from '@/server/env/schema';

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
      publicVapidKey={optionalPushEnv(process.env)?.publicKey}
      emailAvailable={Boolean(optionalAuthProvider('email', process.env))}
      feedAvailable={Boolean(process.env.CALENDAR_FEED_SECRET?.trim())}
      initialSheet={
        sheet === 'subscription' || sheet === 'delete' ? sheet : undefined
      }
      remindersSaved={saved === 'reminders'}
    />
  );
}
