import { settingsCopy } from '@/modules/preferences/ui/settings-copy';
import { SettingsEditor } from '@/modules/preferences/ui/settings-editor';
import { requireSettingsOwner } from '@/modules/preferences/settings-owner';

export const metadata = { title: settingsCopy.choicesTitle };

export default async function SettingsChoicesPage() {
  const { preferences } = await requireSettingsOwner();
  return (
    <SettingsEditor section="choices" initialChoices={preferences.choices} />
  );
}
