import { and, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { readPreferences } from '../preferences/repository';
import type { Choices } from '../preferences/choices';
import type { Day, EventType, SourceId } from '../sources/types';
import type { getDb } from '../../server/db/client';
import { events, sourceChanges, sourceItems } from '../../server/db/schema';
import { matchesCalendarSource } from './view';

export type CalendarDb = Pick<ReturnType<typeof getDb>, 'select'>;
export type CalendarOwner = NonNullable<
  Awaited<ReturnType<typeof readPreferences>>
> & { userId: string };
export interface EventWindow {
  from?: Day;
  until?: Day;
  source?: SourceId;
}

const eventTypes: Record<Choices['events'][number], EventType> = {
  publish: 'publication',
  effect: 'effective',
  open: 'consultation_open',
  close: 'consultation_close',
};

const eventFields = {
  id: events.id,
  type: events.type,
  day: events.eventDate,
  scheduleVersion: events.scheduleVersion,
  schedulable: events.schedulable,
  source: sourceItems.sourceId,
  title: sourceItems.title,
  officialUrl: sourceItems.officialUrl,
  lastObservedAt: sourceItems.lastObservedAt,
  taxonomyId: sourceItems.taxonomyId,
  entity: sourceItems.entity,
  evidence: sourceItems.evidence,
};

export async function readCalendarOwner(
  db: CalendarDb,
  userId: string,
): Promise<CalendarOwner | null> {
  const preferences = await readPreferences(db, userId);
  return preferences && { userId, ...preferences };
}

function eventFilter(
  { choices }: CalendarOwner,
  { from, until, source: selected }: EventWindow,
) {
  const groups = [
    ['uqn', choices.gazette],
    ['istitlaa', choices.consultation],
  ] as const;
  const branches: SQL[] = [];
  for (const [source, group] of groups) {
    if (!matchesCalendarSource(source, selected)) continue;
    const sourceFilter = eq(sourceItems.sourceId, source);
    if (group.mode === 'all') branches.push(sourceFilter);
    else if (group.ids.length) {
      branches.push(
        sql`(${sourceFilter} and ${inArray(sourceItems.taxonomyId, group.ids.map(String))})`,
      );
    }
  }
  return and(
    inArray(
      events.type,
      choices.events.map((type) => eventTypes[type]),
    ),
    or(...branches) ?? sql`false`,
    from ? gte(events.eventDate, from) : undefined,
    until ? lt(events.eventDate, until) : undefined,
  );
}

function eventQuery(db: CalendarDb) {
  const change = db
    .select({ oldDay: sourceChanges.oldDate, newDay: sourceChanges.newDate })
    .from(sourceChanges)
    .where(
      and(
        eq(events.type, 'consultation_close'),
        eq(sourceChanges.eventId, events.id),
        eq(sourceChanges.kind, 'closing_changed'),
        lte(sourceChanges.version, events.scheduleVersion),
      ),
    )
    .orderBy(desc(sourceChanges.version))
    .limit(1)
    .as('closing_revision');
  return db
    .select({
      ...eventFields,
      revision: { oldDay: change.oldDay, newDay: change.newDay },
    })
    .from(events)
    .innerJoin(sourceItems, eq(events.sourceItemId, sourceItems.id))
    .leftJoinLateral(change, sql`true`);
}

function toEvent({
  revision,
  ...event
}: Awaited<ReturnType<typeof eventQuery>>[number]) {
  return {
    ...event,
    closingChange:
      revision?.oldDay && revision.newDay === event.day
        ? { oldDay: revision.oldDay, newDay: revision.newDay }
        : null,
  };
}

export type CalendarEvent = ReturnType<typeof toEvent>;

export async function readFilteredEvents(
  db: CalendarDb,
  owner: CalendarOwner,
  window: EventWindow = {},
  itemIds?: string[],
): Promise<CalendarEvent[]> {
  return (
    await eventQuery(db).where(
      and(
        eventFilter(owner, window),
        itemIds && inArray(sourceItems.id, itemIds),
      ),
    )
  ).map(toEvent);
}

export async function hasFilteredEvents(
  db: CalendarDb,
  owner: CalendarOwner,
  window: EventWindow,
): Promise<boolean> {
  const [row] = await db
    .select({ id: events.id })
    .from(events)
    .innerJoin(sourceItems, eq(events.sourceItemId, sourceItems.id))
    .where(eventFilter(owner, window))
    .limit(1);
  return row !== undefined;
}

export async function readNextCalendarDeadline(
  db: CalendarDb,
  owner: CalendarOwner,
  from: Day,
  source?: SourceId,
): Promise<CalendarEvent | null> {
  const [row] = await eventQuery(db)
    .where(
      and(
        eventFilter(owner, { from, source }),
        inArray(events.type, ['consultation_close', 'effective']),
        eq(events.schedulable, true),
      ),
    )
    .orderBy(
      events.eventDate,
      desc(eq(events.type, 'consultation_close')),
      events.id,
    )
    .limit(1);
  return row ? toEvent(row) : null;
}

export async function readFilteredEvent(
  db: CalendarDb,
  owner: CalendarOwner,
  eventId: string,
): Promise<CalendarEvent | null> {
  const [row] = await eventQuery(db)
    .where(and(eventFilter(owner, {}), eq(events.id, eventId)))
    .limit(1);
  return row ? toEvent(row) : null;
}
