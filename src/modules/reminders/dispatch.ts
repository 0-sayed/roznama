import { and, asc, desc, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { readCalendarOwner, readFilteredEvent } from '../calendar/repository';
import { sourceClientDb } from '../sources/repository';
import {
  changeDeliveries,
  deliveryAttempts,
  dispatchRuns,
  pushSubscriptions,
  users,
} from '../../server/db/schema';
import { planClosedBatches, readBundleTarget } from './batches';
import {
  claimDue,
  claimMatch,
  deferFailedPreparation,
  finishClaim,
  readClaim,
  type Claim,
} from './claims';
import type { Clock, ProviderResult, SendPolicy, Target } from './contracts';
import { reminderTarget } from './copy';
import { createReminderEmailSender } from './email';
import { withDeliveryGate, type Transaction } from './gate';
import { reconcileExistingOwners } from './planner';
import { createPushSender } from './push';
import { optionalPushEnv } from './push-env';
import { getDb, getPool } from '../../server/db/client';
import { optionalAuthProvider, readShellEnv } from '../../server/env/schema';
import { leadSchedule } from './schedule';
import { retirePush, type Installation } from './subscriptions';

export interface DispatchOptions {
  pool: Pool;
  clock: Clock;
  origin: string;
  push?: (
    installation: Installation,
    target: Target,
    policy: SendPolicy,
  ) => Promise<ProviderResult>;
  email?: (
    recipient: string,
    target: Target,
    policy: SendPolicy,
  ) => Promise<ProviderResult>;
}
export interface DispatchCounts {
  claimed: number;
  attempts: number;
  accepted: number;
  retryable: number;
  retired: number;
  rejected: number;
  unknown: number;
}

type Attempt = typeof deliveryAttempts.$inferSelect;
type Parent =
  { reminderId: string } | { changeId: string } | { testRequestId: string };

export async function startAttempt(
  tx: Transaction,
  input: {
    parent: Parent;
    userId: string;
    installation?: Installation;
    target: Target;
    ordinal: number;
    now: Date;
  },
) {
  const { parent, userId, installation, target, ordinal, now } = input;
  const [attempt] = await tx
    .insert(deliveryAttempts)
    .values({
      ...parent,
      userId,
      subscriptionId: installation?.id,
      generation: installation?.generation,
      target,
      ordinal,
      startedAt: now,
    })
    .returning();
  if (!attempt) throw new Error('Delivery intent unavailable');
  return attempt;
}

export async function recordAttempt(
  tx: Transaction,
  attempt: Attempt,
  result: ProviderResult,
  now: Date,
) {
  await tx
    .update(deliveryAttempts)
    .set({
      state: result.state,
      code: result.code,
      retryAfterAt: result.retryAfterAt,
      completedAt: now,
    })
    .where(
      and(
        eq(deliveryAttempts.id, attempt.id),
        eq(deliveryAttempts.state, 'started'),
      ),
    );
  if (
    result.state === 'retired' &&
    attempt.subscriptionId &&
    attempt.generation
  ) {
    await retirePush(tx, attempt.subscriptionId, attempt.generation);
  }
}

function retryAt(attempt: Attempt) {
  const delay = attempt.ordinal === 1 ? 900_000 : 1_800_000;
  return new Date(
    Math.max(
      attempt.retryAfterAt?.getTime() ?? 0,
      (attempt.completedAt ?? attempt.startedAt).getTime() + delay,
    ),
  );
}

async function prepare(
  tx: Transaction,
  options: DispatchOptions,
  claim: Claim,
) {
  const row = await readClaim(tx, claim);
  if (!row) return undefined;
  const now = options.clock();
  const attemptParent =
    claim.kind === 'reminder'
      ? deliveryAttempts.reminderId
      : deliveryAttempts.changeId;
  const workAttempts = eq(attemptParent, row.id);
  // A durable intent left by a failed process cannot be safely replayed.
  await tx
    .update(deliveryAttempts)
    .set({ state: 'unknown', code: 'interrupted', completedAt: now })
    .where(and(workAttempts, eq(deliveryAttempts.state, 'started')));
  const attempts = await tx
    .select()
    .from(deliveryAttempts)
    .where(workAttempts)
    .orderBy(desc(deliveryAttempts.ordinal));
  const accepted = attempts.some(({ state }) => state === 'accepted');
  const unknown = attempts.some(({ state }) => state === 'unknown');
  if (row.expiresAt <= now) {
    await finishClaim(
      tx,
      claim,
      accepted ? 'accepted' : unknown ? 'unknown' : 'expired',
    );
    return undefined;
  }
  if (!row.claimExpiresAt || row.claimExpiresAt <= now) {
    await finishClaim(tx, claim, 'pending', now);
    return undefined;
  }
  const owner = await readCalendarOwner(tx, row.userId);
  if (
    !owner ||
    owner.channel === 'off' ||
    (row.channel !== owner.channel &&
      ('scheduleVersion' in row || attempts.length > 0))
  ) {
    await finishClaim(tx, claim, 'superseded');
    return undefined;
  }

  let target: Target | null;
  let factIds: string[] | undefined;
  if ('scheduleVersion' in row) {
    const event = await readFilteredEvent(tx, owner, row.eventId);
    const valid =
      event?.scheduleVersion === row.scheduleVersion &&
      claim.scheduleVersion === row.scheduleVersion &&
      leadSchedule(event, owner.choices).some(
        ({ dueAt, leadDays }) =>
          leadDays === row.leadDays && dueAt.getTime() === row.dueAt.getTime(),
      );
    target = valid ? reminderTarget(event, row.leadDays) : null;
  } else {
    const bundle = await readBundleTarget(tx, row, now);
    target = bundle?.target ?? null;
    factIds = bundle?.sourceChangeIds;
  }

  if (!target) {
    await finishClaim(tx, claim, 'superseded');
    return undefined;
  }

  let email: string | undefined;
  if (
    (owner.channel === 'email' && !options.email) ||
    (owner.channel === 'push' && !options.push)
  ) {
    await finishClaim(
      tx,
      claim,
      'pending',
      new Date(Math.min(row.expiresAt.getTime(), now.getTime() + 900_000)),
    );
    return undefined;
  }
  let installations: (Installation | undefined)[] = [];
  if (owner.channel === 'email' && options.email) {
    const [user] = await tx
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.id, row.userId), eq(users.emailVerified, true)));
    email = user?.email;
    if (email) installations = [undefined];
  }
  if (owner.channel === 'push' && options.push) {
    installations = await tx
      .select()
      .from(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, row.userId),
          eq(pushSubscriptions.active, true),
          or(
            isNull(pushSubscriptions.expiresAt),
            gt(pushSubscriptions.expiresAt, now),
          ),
        ),
      )
      .orderBy(asc(pushSubscriptions.seenAt), asc(pushSubscriptions.id));
  }

  let nextAt: Date | undefined;
  for (const installation of installations) {
    const previous = attempts.find(
      (attempt) =>
        (attempt.subscriptionId ?? undefined) === installation?.id &&
        (attempt.generation ?? undefined) === installation?.generation,
    );
    if (previous) {
      if (previous.state !== 'retryable' || previous.ordinal >= 3) continue;
      const retry = retryAt(previous);
      if (retry >= row.expiresAt) continue;
      if (retry > now) {
        if (!nextAt || retry < nextAt) nextAt = retry;
        continue;
      }
    }
    const parent =
      claim.kind === 'reminder' ? { reminderId: row.id } : { changeId: row.id };
    if (
      claim.kind === 'change' &&
      !attempts.length &&
      target.eventId &&
      factIds
    ) {
      await tx
        .update(changeDeliveries)
        .set({
          channel: owner.channel,
          target,
          eventId: target.eventId,
          sourceChangeIds: factIds,
        })
        .where(claimMatch(claim));
    }
    const attempt = await startAttempt(tx, {
      parent,
      userId: row.userId,
      installation,
      target,
      ordinal: (previous?.ordinal ?? 0) + 1,
      now,
    });
    const policy = {
      id: row.id,
      origin: options.origin,
      now,
      expiresAt: row.expiresAt,
      deadline: new Date(
        Math.min(
          row.expiresAt.getTime(),
          row.claimExpiresAt.getTime(),
          now.getTime() + 8000,
        ),
      ),
    };
    return { attempt, target, installation, email, policy };
  }

  await finishClaim(
    tx,
    claim,
    nextAt
      ? 'pending'
      : accepted
        ? 'accepted'
        : unknown
          ? 'unknown'
          : attempts.some(
                (attempt) =>
                  attempt.state === 'retryable' &&
                  attempt.ordinal < 3 &&
                  retryAt(attempt) >= row.expiresAt,
              )
            ? 'expired'
            : 'failed',
    nextAt,
  );
  return undefined;
}

export async function dispatchDue(
  options: DispatchOptions,
): Promise<DispatchCounts> {
  const counts: DispatchCounts = {
    claimed: 0,
    attempts: 0,
    accepted: 0,
    retryable: 0,
    retired: 0,
    rejected: 0,
    unknown: 0,
  };
  const end = performance.now() + 480_000;
  while (counts.claimed < 100 && performance.now() < end) {
    const client = await options.pool.connect();
    const [claim] = await sourceClientDb(client)
      .transaction((tx) => claimDue(tx, options.clock(), 1))
      .finally(() => {
        client.release();
      });
    if (!claim) break;
    counts.claimed++;
    await withDeliveryGate(options.pool, async (locked) => {
      const db = sourceClientDb(locked);
      const intent = await db
        .transaction((tx) => prepare(tx, options, claim))
        .catch(async () => {
          await db.transaction((tx) =>
            deferFailedPreparation(tx, claim, options.clock()),
          );
          return undefined;
        });
      if (!intent) return;
      const { attempt, target, policy, installation, email } = intent;
      let result: ProviderResult;
      try {
        const now = options.clock();
        const sendPolicy = { ...policy, now };
        if (now >= policy.deadline)
          result = { state: 'retryable', code: 'send_budget_elapsed' };
        else if (installation && options.push)
          result = await options.push(installation, target, sendPolicy);
        else if (email && options.email)
          result = await options.email(email, target, sendPolicy);
        else result = { state: 'rejected', code: 'transport_unavailable' };
      } catch {
        result = { state: 'unknown', code: 'unacknowledged' };
      }
      await db.transaction(async (tx) => {
        const completed = options.clock();
        await recordAttempt(tx, attempt, result, completed);
        await finishClaim(tx, claim, 'pending', completed);
      });
      counts.attempts++;
      counts[result.state]++;
    });
  }
  return counts;
}

export async function runDispatch({
  databaseUrl,
  clock,
  log,
}: {
  databaseUrl: string;
  clock: Clock;
  log: Pick<Logger, 'info'>;
}): Promise<DispatchCounts> {
  const db = getDb(databaseUrl);
  const pool = getPool(databaseUrl);
  const [run] = await db
    .insert(dispatchRuns)
    .values({ startedAt: clock() })
    .returning({ id: dispatchRuns.id });
  if (!run) throw new Error('Dispatch run unavailable');
  try {
    const push = optionalPushEnv(process.env);
    const email = optionalAuthProvider('email', process.env);
    const { appOrigin } = readShellEnv(process.env);
    await withDeliveryGate(pool, (client) =>
      sourceClientDb(client).transaction(async (tx) => {
        const [baseline] = await tx
          .select({ id: dispatchRuns.id })
          .from(dispatchRuns)
          .where(isNotNull(dispatchRuns.baselineCompletedAt))
          .limit(1);
        if (!baseline) {
          await reconcileExistingOwners(tx, clock());
          await tx
            .update(dispatchRuns)
            .set({ baselineCompletedAt: clock() })
            .where(eq(dispatchRuns.id, run.id));
        }
        await planClosedBatches(tx, clock());
      }),
    );
    const counts = await dispatchDue({
      pool,
      clock,
      origin: appOrigin,
      push: push ? createPushSender(push) : undefined,
      email: email ? createReminderEmailSender(email) : undefined,
    });
    await db
      .update(dispatchRuns)
      .set({
        outcome: 'succeeded',
        counts: { ...counts },
        completedAt: clock(),
      })
      .where(eq(dispatchRuns.id, run.id));
    log.info({ event: 'dispatch.outcome', ...counts }, 'Dispatch outcomes');
    return counts;
  } catch (error) {
    await db
      .update(dispatchRuns)
      .set({ outcome: 'failed', completedAt: clock() })
      .where(eq(dispatchRuns.id, run.id));
    throw error;
  }
}
