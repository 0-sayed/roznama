import { SettingsEditor } from '@/modules/preferences/ui/settings-editor';
import { requireSettingsOwner } from '@/modules/preferences/settings-owner';

export default async function SettingsRemindersPage() {
  const { preferences } = await requireSettingsOwner();
  return (
    <SettingsEditor section="reminders" initialChoices={preferences.choices} />
  );
}
