import { settingsCopy } from '@/modules/preferences/ui/settings-copy';
import { SettingsEditor } from '@/modules/preferences/ui/settings-editor';
import { requireSettingsOwner } from '@/modules/preferences/settings-owner';

export const metadata = { title: settingsCopy.reminderTitle };

export default async function SettingsRemindersPage() {
  const { preferences } = await requireSettingsOwner();
  return (
    <SettingsEditor section="reminders" initialChoices={preferences.choices} />
  );
}
