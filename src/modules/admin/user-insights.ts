import { countDistinct, eq, isNotNull, sql } from 'drizzle-orm';
import type { getDb } from '../../server/db/client';
import {
  accounts,
  calendarFeeds,
  preferences,
  pushSubscriptions,
  sessions,
  users,
} from '../../server/db/schema';
import { countryForIp } from '../../server/geo/country';
import { logger, safeFailure } from '../../server/logging';
import type { Transaction } from '../reminders/gate';

const day = 86_400_000;
const weeks = 8;
const riyadhDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh',
});

export type UserInsights = Awaited<ReturnType<typeof readUserInsights>>;

export async function readUserInsights(
  db: ReturnType<typeof getDb> | Transaction,
  now: Date,
  lookup: (ip: string | null) => string | null = countryForIp,
) {
  const since = (days: number) => new Date(now.getTime() - days * day);
  const latestIp = db
    .selectDistinctOn([sessions.userId], {
      userId: sessions.userId,
      ip: sessions.ipAddress,
    })
    .from(sessions)
    .where(isNotNull(sessions.ipAddress))
    .orderBy(
      sessions.userId,
      sql`${sessions.createdAt} desc`,
      sql`${sessions.id} desc`,
    )
    .as('latest_ip');
  const [totals] = await db
    .select({
      total: sql<number>`count(*)::int`,
      newLast7: sql<number>`count(*) filter (where ${users.createdAt} >= ${since(7)})::int`,
      newLast30: sql<number>`count(*) filter (where ${users.createdAt} >= ${since(30)})::int`,
    })
    .from(users);
  const [active] = await db
    .select({
      last7: sql<number>`count(distinct ${sessions.userId}) filter (where ${sessions.updatedAt} >= ${since(7)})::int`,
      last30: sql<number>`count(distinct ${sessions.userId}) filter (where ${sessions.updatedAt} >= ${since(30)})::int`,
    })
    .from(sessions);
  const people = await db
    .select({
      createdAt: users.createdAt,
      country: users.country,
      ip: latestIp.ip,
    })
    .from(users)
    .leftJoin(latestIp, eq(latestIp.userId, users.id));
  const [google] = await db
    .select({ count: countDistinct(accounts.userId) })
    .from(accounts)
    .where(eq(accounts.providerId, 'google'));
  const channelRows = await db
    .select({
      channel: preferences.channel,
      count: sql<number>`count(*)::int`,
    })
    .from(preferences)
    .groupBy(preferences.channel);
  const [push] = await db
    .select({ count: countDistinct(pushSubscriptions.userId) })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.active, true));
  const [feeds] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(calendarFeeds);
  const total = totals?.total ?? 0;

  let lookupFailed = false;
  const resolve = (ip: string | null) => {
    if (lookupFailed) return null;
    try {
      return lookup(ip);
    } catch (error) {
      lookupFailed = true;
      logger.error(
        { event: 'admin.country_lookup_failed', ...safeFailure(error) },
        'Admin country lookup failed',
      );
      return null;
    }
  };
  const byCountry = new Map<string | null, number>();
  for (const { country, ip } of people) {
    const code = country ?? resolve(ip);
    byCountry.set(code, (byCountry.get(code) ?? 0) + 1);
  }
  const countries = [...byCountry]
    .map(([country, count]) => ({ country, count }))
    .sort(
      (a, b) =>
        Number(a.country === null) - Number(b.country === null) ||
        b.count - a.count ||
        (a.country ?? '').localeCompare(b.country ?? ''),
    );

  const weekly = Array.from({ length: weeks }, (_, index) => {
    const start = since(7 * (weeks - index));
    const end = since(7 * (weeks - index - 1));
    return {
      start: riyadhDate.format(start),
      count: people.filter(
        ({ createdAt }) => createdAt >= start && createdAt < end,
      ).length,
    };
  });

  const channels = { push: 0, email: 0, off: 0, none: 0 };
  for (const { channel, count } of channelRows) channels[channel] = count;
  channels.none = total - channels.push - channels.email - channels.off;
  const googleUsers = google?.count ?? 0;

  return {
    total,
    newLast7: totals?.newLast7 ?? 0,
    newLast30: totals?.newLast30 ?? 0,
    activeLast7: active?.last7 ?? 0,
    activeLast30: active?.last30 ?? 0,
    weekly,
    countries,
    signIn: { google: googleUsers, email: total - googleUsers },
    channels,
    pushDevices: push?.count ?? 0,
    calendarFeeds: feeds?.count ?? 0,
  };
}
