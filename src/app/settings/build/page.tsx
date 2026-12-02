import { SettingsEditor } from '@/modules/preferences/ui/settings-editor';
import { requireSettingsOwner } from '@/modules/preferences/settings-owner';

export default async function SettingsChoicesPage() {
  const { preferences } = await requireSettingsOwner();
  return (
    <SettingsEditor section="choices" initialChoices={preferences.choices} />
  );
}
