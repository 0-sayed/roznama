import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { eventLabel } from '../calendar/copy';
import { readFilteredEvents } from '../calendar/repository';
import { readPreferences } from '../preferences/repository';
import {
  changeDeliveries,
  preferences,
  reminderFetchBatches,
  sourceChanges,
  sourceRuns,
} from '../../server/db/schema';
import type { Clock, Target } from './contracts';
import type { Transaction } from './gate';

const batchLockSeed = 1412444212;
const lifetime = 86_400_000;
const kinds = [
  'publication_new',
  'closing_changed',
  'closed_early',
  'reopened',
] as const;
type Fact = typeof sourceChanges.$inferSelect;
type Delivery = typeof changeDeliveries.$inferSelect;

export async function withReminderFetchBatch<T>(
  pool: Pool,
  clock: Clock,
  work: (batchId: string) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const id = randomUUID();
  let held = false;
  let discard = false;
  const connection = { lost: false };
  const onError = () => {
    connection.lost = true;
  };
  client.on('error', onError);
  try {
    const lock = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock(hashtextextended($1::text, $2)) as locked',
      [id, batchLockSeed],
    );
    held = lock.rows[0]?.locked === true;
    if (!held) throw new Error('Fetch batch lock unavailable');
    await client.query(
      'insert into reminder_fetch_batches (id, started_at) values ($1, $2)',
      [id, clock()],
    );
    try {
      return await work(id);
    } finally {
      await client.query(
        'update reminder_fetch_batches set sealed_at = $2 where id = $1',
        [id, clock()],
      );
    }
  } finally {
    try {
      if (held && !connection.lost) {
        const released = await client.query<{ unlocked: boolean }>(
          'select pg_advisory_unlock(hashtextextended($1::text, $2)) as unlocked',
          [id, batchLockSeed],
        );
        discard = released.rows[0]?.unlocked !== true;
      } else discard = true;
    } catch {
      discard = true;
    } finally {
      client.removeListener('error', onError);
      client.release(discard || connection.lost);
    }
  }
}

async function matchingFacts(tx: Transaction, userId: string, facts: Fact[]) {
  const owner = await readPreferences(tx, userId);
  if (!owner || owner.channel === 'off' || !facts.length) return [];
  const events = await readFilteredEvents(tx, { ...owner, userId }, {}, [
    ...new Set(facts.map((fact) => fact.itemId)),
  ]);
  const byId = new Map(events.map((event) => [event.id, event]));
  return facts.flatMap((fact) => {
    const event = fact.eventId ? byId.get(fact.eventId) : undefined;
    if (
      !event ||
      (fact.kind !== 'publication_new' &&
        (event.scheduleVersion !== fact.version || event.day !== fact.newDate))
    )
      return [];
    if (
      (fact.kind === 'closed_early' && event.schedulable) ||
      (fact.kind === 'reopened' && !event.schedulable)
    )
      return [];
    return [{ fact, event }];
  });
}

function makeTarget(
  matches: Awaited<ReturnType<typeof matchingFacts>>,
): Target | null {
  const first = matches[0];
  if (!first) return null;
  const lines = new Map<string, string[]>();
  for (const { fact, event } of matches) {
    const label =
      fact.kind === 'closing_changed'
        ? 'تغيّر الموعد: ' + (fact.oldDate ?? '') + ' ← ' + event.day
        : fact.kind === 'closed_early'
          ? 'أُغلق الاستطلاع مبكرًا'
          : fact.kind === 'reopened'
            ? 'أُعيد فتح الاستطلاع'
            : eventLabel(event.type);
    const existing = lines.get(event.id);
    if (existing) existing.push(label);
    else lines.set(event.id, [label + ' · ' + event.title]);
  }
  const summary = [...lines.values()].map((parts) => parts.join('، '));
  return {
    eventId: first.event.id,
    title:
      first.fact.kind === 'closing_changed' ? 'تغيّر الموعد' : first.event.title,
    body:
      summary.slice(0, 3).join('\n') +
      (summary.length > 3 ? `\n+${(summary.length - 3).toString()}` : ''),
  };
}

function sortFacts(facts: Fact[]) {
  return facts.sort(
    (a, b) =>
      Number(a.kind === 'publication_new') -
        Number(b.kind === 'publication_new') ||
      a.observedAt.getTime() - b.observedAt.getTime() ||
      (a.eventId ?? '').localeCompare(b.eventId ?? '') ||
      a.factKey.localeCompare(b.factKey),
  );
}

async function eligibleFacts(tx: Transaction, batchId: string, ids?: string[]) {
  const rows = await tx
    .select({ fact: sourceChanges })
    .from(sourceChanges)
    .innerJoin(sourceRuns, eq(sourceChanges.runId, sourceRuns.id))
    .where(
      and(
        eq(sourceRuns.reminderBatchId, batchId),
        eq(sourceRuns.outcome, 'succeeded'),
        eq(sourceChanges.immediateEligible, true),
        eq(sourceChanges.silent, false),
        inArray(sourceChanges.kind, kinds),
        ids && inArray(sourceChanges.id, ids),
      ),
    );
  return sortFacts(rows.map(({ fact }) => fact));
}

export async function readBundleTarget(
  tx: Transaction,
  delivery: Delivery,
  now: Date,
): Promise<{ target: Target; sourceChangeIds: string[] } | null> {
  if (delivery.expiresAt <= now) return null;
  const matches = await matchingFacts(
    tx,
    delivery.userId,
    await eligibleFacts(tx, delivery.batchId, delivery.sourceChangeIds),
  );
  const target = makeTarget(matches);
  if (
    delivery.target &&
    (matches.length !== delivery.sourceChangeIds.length ||
      target?.eventId !== delivery.target.eventId ||
      target.title !== delivery.target.title ||
      target.body !== delivery.target.body)
  )
    return null;
  return target
    ? { target, sourceChangeIds: matches.map(({ fact }) => fact.id) }
    : null;
}

export async function planClosedBatches(
  tx: Transaction,
  now: Date,
): Promise<number> {
  const batches = await tx
    .select()
    .from(reminderFetchBatches)
    .where(isNull(reminderFetchBatches.plannedAt))
    .orderBy(reminderFetchBatches.startedAt);
  let count = 0;
  for (const batch of batches) {
    if (!batch.sealedAt) {
      const result = await tx.execute<{
        locked: boolean;
      }>(sql`select pg_try_advisory_xact_lock(
        hashtextextended(${batch.id}::text, ${batchLockSeed})) as locked`);
      if (!result.rows[0]?.locked) continue;
    }
    const facts = await eligibleFacts(tx, batch.id);
    if (facts.length) {
      const expiresAt = new Date(
        Math.min(...facts.map(({ observedAt }) => observedAt.getTime())) +
          lifetime,
      );
      if (expiresAt > now) {
        const owners = await tx
          .select()
          .from(preferences)
          .where(ne(preferences.channel, 'off'));
        for (const { userId, channel } of owners) {
          if (channel === 'off') continue;
          const matches = await matchingFacts(tx, userId, facts);
          const eventId = matches[0]?.event.id;
          if (!eventId) continue;
          const rows = await tx
            .insert(changeDeliveries)
            .values({
              batchId: batch.id,
              userId,
              channel,
              eventId,
              sourceChangeIds: matches.map(({ fact }) => fact.id),
              dueAt: now,
              nextAttemptAt: now,
              expiresAt,
            })
            .onConflictDoNothing()
            .returning({ id: changeDeliveries.id });
          count += rows.length;
        }
      }
    }
    await tx
      .update(reminderFetchBatches)
      .set({ sealedAt: batch.sealedAt ?? now, plannedAt: now })
      .where(eq(reminderFetchBatches.id, batch.id));
  }
  return count;
}
