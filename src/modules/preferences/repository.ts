import { eq } from 'drizzle-orm';

import type { getDb } from '../../server/db/client';
import { preferences } from '../../server/db/schema';
import { choicesSchema, defaultChoices } from './choices';

export type PreferencesDb = Pick<ReturnType<typeof getDb>, 'select' | 'insert'>;
const choicesVersion = 1;

export async function readPreferences(
  db: Pick<PreferencesDb, 'select'>,
  userId: string,
) {
  const [row] = await db
    .select()
    .from(preferences)
    .where(eq(preferences.userId, userId));
  if (!row) return null;
  if (row.choicesVersion !== choicesVersion) {
    throw new Error('Unsupported preference version');
  }
  return { choices: choicesSchema.parse(row.choices), channel: row.channel };
}

export async function ensurePreferences(db: PreferencesDb, userId: string) {
  await db
    .insert(preferences)
    .values({ userId, choices: defaultChoices(), choicesVersion })
    .onConflictDoNothing();
}

export async function saveChoices(
  db: PreferencesDb,
  userId: string,
  input: unknown,
) {
  const choices = choicesSchema.parse(input);
  await db
    .insert(preferences)
    .values({ userId, choices, choicesVersion })
    .onConflictDoUpdate({
      target: preferences.userId,
      set: { choices, choicesVersion },
    });
}
