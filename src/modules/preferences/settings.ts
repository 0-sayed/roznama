import { z } from 'zod';
import { lockDeliveryWrites, type Transaction } from '../reminders/gate';
import { editableChoicesSchema } from './choices';
import { readPreferences } from './repository';
import { writeReminderChoices } from './writes';

export const settingsPatchSchema = z.discriminatedUnion('section', [
  z.strictObject({
    section: z.literal('choices'),
    choices: editableChoicesSchema.pick({
      gazette: true,
      consultation: true,
      events: true,
    }),
  }),
  z.strictObject({
    section: z.literal('reminders'),
    choices: editableChoicesSchema.pick({ effect: true, close: true }),
  }),
]);

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export async function saveSettings(
  tx: Transaction,
  userId: string,
  patch: SettingsPatch,
  now: Date,
): Promise<'saved' | 'missing'> {
  await lockDeliveryWrites(tx);
  const saved = await readPreferences(tx, userId);
  if (!saved) return 'missing';

  await writeReminderChoices(
    tx,
    userId,
    { ...saved.choices, ...patch.choices },
    now,
  );
  return 'saved';
}
