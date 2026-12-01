import { and, asc, eq, gt, gte, isNull, lte, or } from 'drizzle-orm';
import { readCalendarOwner, readFilteredEvent } from '../calendar/repository';
import type { getDb } from '../../server/db/client';
import { deliveryAttempts, pushSubscriptions } from '../../server/db/schema';
import { targetHref } from './payload';

type Db = Pick<ReturnType<typeof getDb>, 'select'>;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

export class InvalidForegroundCursor extends Error {}

function readCursor(after: string) {
  if (after.length > 140) throw new InvalidForegroundCursor();
  const literal = /^\d{4}-\d{2}-\d{2}T/u.test(after);
  const [date, id] = literal
    ? [after, '00000000-0000-0000-0000-000000000000']
    : Buffer.from(after, 'base64url').toString('utf8').split('|');
  const instant = new Date(date ?? '');
  if (!Number.isFinite(instant.getTime()) || !id || !uuid.test(id))
    throw new InvalidForegroundCursor();
  return { instant, id };
}

export async function readForeground(
  db: Db,
  input: {
    userId: string;
    installationId: string;
    after: string;
    now: Date;
    origin: string;
  },
) {
  const { userId, installationId, after, now, origin } = input;
  const cursor = readCursor(after);
  const owner = await readCalendarOwner(db, userId);
  if (owner?.channel !== 'push') return null;
  const [installation] = await db
    .select({ generation: pushSubscriptions.generation })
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
  if (!installation) return null;
  const recent = new Date(now.getTime() - 300_000);
  const rows = await db
    .select({
      id: deliveryAttempts.id,
      completedAt: deliveryAttempts.completedAt,
      target: deliveryAttempts.target,
    })
    .from(deliveryAttempts)
    .where(
      and(
        eq(deliveryAttempts.userId, userId),
        eq(deliveryAttempts.subscriptionId, installationId),
        eq(deliveryAttempts.generation, installation.generation),
        eq(deliveryAttempts.state, 'accepted'),
        gte(deliveryAttempts.completedAt, recent),
        lte(deliveryAttempts.completedAt, now),
        or(
          gt(deliveryAttempts.completedAt, cursor.instant),
          and(
            eq(deliveryAttempts.completedAt, cursor.instant),
            gt(deliveryAttempts.id, cursor.id),
          ),
        ),
      ),
    )
    .orderBy(asc(deliveryAttempts.completedAt), asc(deliveryAttempts.id))
    .limit(10);
  const items = [];
  for (const {
    id,
    target: { eventId, title, body },
  } of rows) {
    if (eventId && !(await readFilteredEvent(db, owner, eventId))) continue;
    items.push({ id, absoluteHref: targetHref(origin, eventId), title, body });
  }
  const last = rows.at(-1);
  return {
    items,
    cursor: last?.completedAt
      ? Buffer.from(last.completedAt.toISOString() + '|' + last.id).toString(
          'base64url',
        )
      : after,
  };
}
