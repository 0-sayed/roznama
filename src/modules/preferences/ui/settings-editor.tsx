'use client';

import { useState } from 'react';
import { canContinueBuilder, type Choices } from '../choices';
import type { SettingsPatch } from '../settings';
import { BuilderFields, BuilderRequirement } from './builder-fields';
import { OnboardingShell } from './onboarding-shell';
import { ReminderFields } from './reminder-fields';
import { settingsCopy as copy } from './settings-copy';

export function SettingsEditor({
  section,
  initialChoices,
}: {
  section: SettingsPatch['section'];
  initialChoices: Choices;
}) {
  const [choices, setChoices] = useState(initialChoices);
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const editingChoices = section === 'choices';
  const invalidChoices = editingChoices && !canContinueBuilder(choices);
  const { gazette, consultation, events, effect, close } = choices;

  async function save() {
    setStatus('saving');
    const patch: SettingsPatch =
      section === 'choices'
        ? { section, choices: { gazette, consultation, events } }
        : { section, choices: { effect, close } };
    try {
      const response = await fetch('/api/settings/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error('Save failed');
      window.location.replace(
        editingChoices ? '/settings' : '/settings?saved=reminders',
      );
    } catch {
      setStatus('error');
    }
  }

  return (
    <OnboardingShell
      layout={editingChoices ? 'builder' : 'settings'}
      title={editingChoices ? copy.choicesTitle : copy.reminderTitle}
      back="/settings"
      actions={
        <>
          <BuilderRequirement invalid={invalidChoices} />
          <button
            className="onboarding-button"
            disabled={status === 'saving' || invalidChoices}
            onClick={() => void save()}
          >
            {copy.save}
          </button>
        </>
      }
    >
      <fieldset
        className="settings-editor-fields"
        disabled={status === 'saving'}
      >
        {editingChoices ? (
          <BuilderFields choices={choices} onChange={setChoices} />
        ) : (
          <ReminderFields choices={choices} onChange={setChoices} />
        )}
      </fieldset>
      {status === 'error' && (
        <p role="alert" className="onboarding-error">
          {copy.saveError}
        </p>
      )}
    </OnboardingShell>
  );
}
