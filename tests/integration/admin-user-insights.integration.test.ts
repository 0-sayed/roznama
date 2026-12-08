import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { readUserInsights } from '../../src/modules/admin/user-insights';
import { defaultChoices } from '../../src/modules/preferences/choices';
import {
  accounts,
  calendarFeeds,
  preferences,
  pushSubscriptions,
  sessions,
  users,
} from '../../src/server/db/schema';
import {
  migrateOnboardingDb,
  onboardingDb as db,
} from './helpers/onboarding-db';

const now = new Date('2026-12-20T12:00:00+03:00');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);

it('summarizes users by country, activity, sign-in method, and delivery', async () => {
  await migrateOnboardingDb();
  let result: Awaited<ReturnType<typeof readUserInsights>> | undefined;
  await expect(
    db.transaction(async (tx) => {
      await tx.delete(users);
      const id = (label: string) => label + '-' + randomUUID();
      const u1 = id('u1');
      const u2 = id('u2');
      const u3 = id('u3');
      const u4 = id('u4');
      const u5 = id('u5');
      await tx.insert(users).values([
        {
          id: u1,
          name: '',
          email: u1 + '@example.test',
          createdAt: ago(2),
          country: 'SA',
        },
        { id: u2, name: '', email: u2 + '@example.test', createdAt: ago(10) },
        { id: u3, name: '', email: u3 + '@example.test', createdAt: ago(20) },
        {
          id: u4,
          name: '',
          email: u4 + '@example.test',
          createdAt: ago(60),
          country: 'EG',
        },
        { id: u5, name: '', email: u5 + '@example.test', createdAt: ago(3) },
      ]);
      const session = (
        userId: string,
        ipAddress: string,
        createdAt: Date,
        updatedAt = createdAt,
      ) => ({
        id: randomUUID(),
        token: randomUUID(),
        userId,
        ipAddress,
        createdAt,
        updatedAt,
        expiresAt: new Date(now.getTime() + 86_400_000),
      });
      await tx
        .insert(sessions)
        .values([
          session(u1, '8.8.8.8', ago(1)),
          session(u2, '212.26.17.1', ago(3)),
          session(u3, '212.26.17.1', ago(40), ago(15)),
          session(u3, '8.8.8.8', ago(20)),
          session(u5, '10.0.0.1', ago(1 / 24)),
        ]);
      await tx.insert(accounts).values(
        [u1, u5].map((userId) => ({
          id: randomUUID(),
          accountId: randomUUID(),
          providerId: 'google',
          userId,
        })),
      );
      await tx.insert(preferences).values([
        { userId: u1, choices: defaultChoices(), channel: 'push' as const },
        { userId: u2, choices: defaultChoices(), channel: 'email' as const },
        { userId: u3, choices: defaultChoices(), channel: 'off' as const },
        { userId: u5, choices: defaultChoices(), channel: 'push' as const },
      ]);
      const subscription = (userId: string, active: boolean) => ({
        userId,
        active,
        endpoint: 'https://push.example.test/' + randomUUID(),
        p256dh: 'p256dh',
        auth: 'auth',
        seenAt: now,
      });
      await tx
        .insert(pushSubscriptions)
        .values([subscription(u1, true), subscription(u5, false)]);
      await tx
        .insert(calendarFeeds)
        .values({ userId: u1, feedId: randomUUID(), issuedAt: now });
      result = await readUserInsights(tx, now);
      throw new Error('fixture rollback');
    }),
  ).rejects.toThrow('fixture rollback');

  expect(result).toEqual({
    total: 5,
    newLast7: 2,
    newLast30: 4,
    activeLast7: 3,
    activeLast30: 4,
    weekly: [
      { start: '2026-10-25', count: 0 },
      { start: '2026-11-01', count: 0 },
      { start: '2026-11-08', count: 0 },
      { start: '2026-11-15', count: 0 },
      { start: '2026-11-22', count: 0 },
      { start: '2026-11-29', count: 1 },
      { start: '2026-12-06', count: 1 },
      { start: '2026-12-13', count: 2 },
    ],
    countries: [
      { country: 'SA', count: 2 },
      { country: 'EG', count: 1 },
      { country: 'US', count: 1 },
      { country: null, count: 1 },
    ],
    signIn: { google: 2, email: 3 },
    channels: { push: 2, email: 1, off: 1, none: 1 },
    pushDevices: 1,
    calendarFeeds: 1,
  });
});

it('keeps the other insights when the country database cannot be read', async () => {
  await migrateOnboardingDb();
  let result: Awaited<ReturnType<typeof readUserInsights>> | undefined;
  await expect(
    db.transaction(async (tx) => {
      await tx.delete(users);
      const user = 'geo-' + randomUUID();
      await tx.insert(users).values([
        {
          id: user,
          name: '',
          email: user + '@example.test',
          createdAt: ago(1),
        },
        {
          id: user + '-stored',
          name: '',
          email: user + '-stored@example.test',
          createdAt: ago(1),
          country: 'SA',
        },
      ]);
      await tx.insert(sessions).values({
        id: randomUUID(),
        token: randomUUID(),
        userId: user,
        ipAddress: '8.8.8.8',
        expiresAt: new Date(now.getTime() + 86_400_000),
      });
      result = await readUserInsights(tx, now, () => {
        throw new Error('unreadable country database');
      });
      throw new Error('fixture rollback');
    }),
  ).rejects.toThrow('fixture rollback');
  expect(result?.total).toBe(2);
  expect(result?.countries).toEqual([
    { country: 'SA', count: 1 },
    { country: null, count: 1 },
  ]);
});
