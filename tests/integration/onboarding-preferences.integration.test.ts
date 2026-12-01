import { ok } from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  createOnboardingDrafts,
  InvalidOnboardingDraft,
} from '../../src/modules/preferences/onboarding-draft';
import { readPreferences } from '../../src/modules/preferences/repository';
import { closeDb } from '../../src/server/db/client';
import {
  onboardingDrafts,
  preferences,
  users,
} from '../../src/server/db/schema';
import {
  migrateOnboardingDb,
  onboardingDb as db,
  testDatabaseUrl,
} from './helpers/onboarding-db';

const owner = randomUUID();
const other = randomUUID();
const stagedHashes: string[] = [];
const service = createOnboardingDrafts(db);

beforeAll(async () => {
  await migrateOnboardingDb();
  await db.insert(users).values(
    [owner, other].map((id) => ({
      id,
      name: 'Fixture',
      email: id + '@example.test',
      emailVerified: true,
    })),
  );
});

afterAll(async () => {
  if (stagedHashes.length) {
    await db
      .delete(onboardingDrafts)
      .where(inArray(onboardingDrafts.tokenHash, stagedHashes));
  }
  await db.delete(users).where(inArray(users.id, [owner, other]));
  await closeDb(testDatabaseUrl);
});

async function stage(choices: ReturnType<typeof defaultChoices>) {
  const token = await service.stageDraft(choices);
  stagedHashes.push(createHash('sha256').update(token).digest('hex'));
  return token;
}

function mostRecentDraft() {
  const hash = stagedHashes.at(-1);
  ok(hash);
  return hash;
}

describe('account preferences and draft consumption', () => {
  it('initializes defaults once for a new no-draft account', async () => {
    expect(await readPreferences(db, owner)).toBeNull();
    expect(await service.finalizeChoices(owner)).toEqual({
      choices: defaultChoices(),
      channel: 'off',
    });
    await db
      .update(preferences)
      .set({ channel: 'email' })
      .where(eq(preferences.userId, owner));
  });

  it('claims once under parallel submission and rejects a different account', async () => {
    const choices = { ...defaultChoices(), effect: [] };
    const token = await stage(choices);
    expect(
      await Promise.all([
        service.finalizeChoices(owner, token),
        service.finalizeChoices(owner, token),
      ]),
    ).toEqual(Array(2).fill({ choices, channel: 'email' }));
    const [receipt] = await db
      .select()
      .from(onboardingDrafts)
      .where(eq(onboardingDrafts.tokenHash, mostRecentDraft()));
    expect(receipt).toMatchObject({ choices: null, consumedUserId: owner });
    await expect(service.finalizeChoices(other, token)).rejects.toBeInstanceOf(
      InvalidOnboardingDraft,
    );
    expect(await readPreferences(db, other)).toBeNull();
    expect(await service.finalizeChoices(owner)).toEqual({
      choices,
      channel: 'email',
    });
  });

  it('retries a committed old draft without overwriting a newer draft', async () => {
    const old = await stage(defaultChoices());
    await service.finalizeChoices(owner, old);
    const latest = { ...defaultChoices(), close: [] };
    await service.finalizeChoices(owner, await stage(latest));
    expect(await service.finalizeChoices(owner, old)).toEqual({
      choices: latest,
      channel: 'email',
    });
  });

  it('rejects expired, missing and invalid drafts without changing preferences', async () => {
    const token = await stage(defaultChoices());
    await db
      .update(onboardingDrafts)
      .set({ expiresAt: new Date(0) })
      .where(eq(onboardingDrafts.tokenHash, mostRecentDraft()));
    await expect(service.finalizeChoices(other, token)).rejects.toBeInstanceOf(
      InvalidOnboardingDraft,
    );
    await expect(
      service.finalizeChoices(other, 'invalid'),
    ).rejects.toBeInstanceOf(InvalidOnboardingDraft);
    await expect(
      service.stageDraft({ ...defaultChoices(), events: [] }),
    ).rejects.toThrow();
    expect(await readPreferences(db, other)).toBeNull();
  });
});
