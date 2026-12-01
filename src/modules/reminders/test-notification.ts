import { and, eq, gt, gte, isNotNull, isNull, or } from 'drizzle-orm';
import { readCalendarOwner, readFilteredEvents } from '../calendar/repository';
import { riyadhDay } from '../sources/dates';
import { sourceClientDb } from '../sources/repository';
import { deliveryAttempts, pushSubscriptions } from '../../server/db/schema';
import type { ProviderResult, Target } from './contracts';
import { notificationCopy } from './copy';
import { recordAttempt, startAttempt, type DispatchOptions } from './dispatch';
import { withDeliveryGate } from './gate';

interface Input {
  installationId: string;
  requestId: string;
}
type Status = ProviderResult['state'] | 'limited' | 'unavailable';

export async function sendTestNotification(
  {
    pool,
    clock,
    origin,
    push,
  }: Pick<DispatchOptions, 'pool' | 'clock' | 'origin' | 'push'>,
  userId: string,
  { requestId, installationId }: Input,
): Promise<Status> {
  if (!push) return 'unavailable';
  return withDeliveryGate(pool, async (client) => {
    const db = sourceClientDb(client);
    const intent = await db.transaction(async (tx) => {
      const now = clock();
      const owner = await readCalendarOwner(tx, userId);
      if (owner?.channel !== 'push') return { status: 'unavailable' as const };
      const [installation] = await tx
        .select()
        .from(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.id, installationId),
            eq(pushSubscriptions.userId, userId),
            eq(pushSubscriptions.active, true),
            or(
              isNull(pushSubscriptions.expiresAt),
              gt(pushSubscriptions.expiresAt, now),
            ),
          ),
        );
      if (!installation) return { status: 'unavailable' as const };
      const [existing] = await tx
        .select()
        .from(deliveryAttempts)
        .where(
          and(
            eq(deliveryAttempts.userId, userId),
            eq(deliveryAttempts.testRequestId, requestId),
          ),
        );
      if (existing) {
        if (
          existing.subscriptionId !== installationId ||
          existing.generation !== installation.generation
        )
          return { status: 'unavailable' as const };
        if (existing.state !== 'started') return { status: existing.state };
        await recordAttempt(
          tx,
          existing,
          { state: 'unknown', code: 'interrupted' },
          now,
        );
        return { status: 'unknown' as const };
      }
      const [recent] = await tx
        .select({ id: deliveryAttempts.id })
        .from(deliveryAttempts)
        .where(
          and(
            eq(deliveryAttempts.userId, userId),
            isNotNull(deliveryAttempts.testRequestId),
            gte(deliveryAttempts.startedAt, new Date(now.getTime() - 60_000)),
          ),
        )
        .limit(1);
      if (recent) return { status: 'limited' as const };
      const candidates = await readFilteredEvents(tx, owner, {
        from: riyadhDay(now),
      });
      const event = candidates.sort(
        (a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id),
      )[0];
      const target: Target = {
        eventId: event?.id ?? null,
        title: notificationCopy.brand,
        body: notificationCopy.test,
      };
      const attempt = await startAttempt(tx, {
        parent: { testRequestId: requestId },
        userId,
        installation,
        target,
        ordinal: 1,
        now,
      });
      return { attempt, target, installation, now };
    });
    if (intent.status) return intent.status;
    const { attempt, target, installation, now } = intent;
    let result: ProviderResult;
    try {
      result = await push(installation, target, {
        id: attempt.id,
        origin,
        now,
        deadline: new Date(now.getTime() + 8000),
        expiresAt: new Date(now.getTime() + 60_000),
      });
    } catch {
      result = { state: 'unknown', code: 'unacknowledged' };
    }
    await db.transaction((tx) => recordAttempt(tx, attempt, result, clock()));
    return result.state;
  });
}
