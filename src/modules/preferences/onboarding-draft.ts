import { createHash, randomBytes } from 'node:crypto';
import { eq, lte } from 'drizzle-orm';

import type { getDb } from '../../server/db/client';
import { onboardingDrafts } from '../../server/db/schema';
import { type Choices, choicesSchema } from './choices';
import { ensurePreferences, readPreferences } from './repository';
import { lockDeliveryWrites } from '../reminders/gate';
import { writeReminderChoices } from './writes';

export const draftLifetimeSeconds = 24 * 60 * 60;

export class InvalidOnboardingDraft extends Error {
  constructor() {
    super('Invalid onboarding draft');
  }
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function createOnboardingDrafts(db: ReturnType<typeof getDb>) {
  return {
    async stageDraft(input: Choices) {
      const choices = choicesSchema.parse(input);
      const token = randomBytes(32).toString('base64url');
      const now = new Date();
      await db
        .delete(onboardingDrafts)
        .where(lte(onboardingDrafts.expiresAt, now));
      await db.insert(onboardingDrafts).values({
        tokenHash: tokenHash(token),
        choices,
        expiresAt: new Date(now.getTime() + draftLifetimeSeconds * 1000),
      });
      return token;
    },

    async finalizeChoices(userId: string, token?: string) {
      return db.transaction(async (tx) => {
        await lockDeliveryWrites(tx);
        if (token === undefined) {
          await ensurePreferences(tx, userId);
        } else {
          if (!/^[A-Za-z0-9_-]{43}$/.test(token))
            throw new InvalidOnboardingDraft();
          const claim = eq(onboardingDrafts.tokenHash, tokenHash(token));
          const [draft] = await tx
            .select()
            .from(onboardingDrafts)
            .where(claim)
            .for('update');
          const now = new Date();
          if (
            !draft ||
            draft.expiresAt <= now ||
            (draft.consumedUserId && draft.consumedUserId !== userId)
          ) {
            throw new InvalidOnboardingDraft();
          }
          if (!draft.consumedUserId) {
            await writeReminderChoices(tx, userId, draft.choices, new Date());
            await tx
              .update(onboardingDrafts)
              .set({ choices: null, consumedUserId: userId, consumedAt: now })
              .where(claim);
          }
        }
        const saved = await readPreferences(tx, userId);
        if (!saved) throw new Error('Missing preferences for account');
        return saved;
      });
    },
  };
}
