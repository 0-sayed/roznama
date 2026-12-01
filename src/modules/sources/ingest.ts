import { and, eq, max } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import {
  events,
  sourceChanges,
  sourceFetchRequests,
  sourceItems,
  sourceRuns,
  sources,
} from '../../server/db/schema';
import { sourceClientDb, type StartedSourceRun } from './repository';
import { lockDeliveryWrites } from '../reminders/gate';
import { reconcileItems } from '../reminders/planner';
import type {
  CompleteSnapshot,
  Day,
  EventType,
  IncompleteSnapshot,
  SourceChangeKind,
  SourceObservation,
} from './types';

type Transaction = Parameters<
  Parameters<ReturnType<typeof sourceClientDb>['transaction']>[0]
>[0];
type StoredEvent = typeof events.$inferSelect;
type StoredItem = typeof sourceItems.$inferSelect;
type IngestCounts = StartedSourceRun['counts'];
type Fact = Pick<
  typeof sourceChanges.$inferInsert,
  'kind' | 'oldDate' | 'newDate' | 'oldState' | 'newState'
>;

function expectedEvents(
  item: SourceObservation,
): Map<EventType, Pick<StoredEvent, 'eventDate' | 'schedulable'>> {
  if (item.source === 'uqn') {
    const result = new Map<
      EventType,
      Pick<StoredEvent, 'eventDate' | 'schedulable'>
    >();
    result.set('publication', {
      eventDate: item.publication,
      schedulable: false,
    });
    if (item.effect.state === 'verified' && item.effect.date) {
      result.set('effective', {
        eventDate: item.effect.date,
        schedulable: true,
      });
    }
    return result;
  }
  return new Map([
    ['consultation_open', { eventDate: item.opening, schedulable: false }],
    [
      'consultation_close',
      { eventDate: item.closing, schedulable: item.state === 'active' },
    ],
  ]);
}

function initialFact(type: EventType): SourceChangeKind | null {
  switch (type) {
    case 'publication':
      return 'publication_new';
    case 'effective':
      return 'effective_verified';
    case 'consultation_open':
      return 'consultation_new';
    case 'consultation_close':
      return null;
  }
}

function notice(kind: SourceChangeKind) {
  return (
    kind === 'publication_new' ||
    kind === 'closing_changed' ||
    kind === 'closed_early' ||
    kind === 'reopened'
  );
}

function storedEvidenceChanged(
  old: StoredItem['evidence'],
  item: SourceObservation,
) {
  if (old.source === 'uqn' && item.source === 'uqn') {
    return (
      old.effect.reason !== item.effect.reason ||
      old.effect.clause !== item.effect.clause ||
      old.effect.portalDateRaw !== item.effect.portalDateRaw
    );
  }
  if (old.source === 'istitlaa' && item.source === 'istitlaa') {
    return (
      old.portalStatus !== item.portalStatus ||
      old.allowComment !== item.allowComment ||
      old.hasResults !== item.hasResults
    );
  }
  return false;
}

async function commitItem(
  tx: Transaction,
  run: StartedSourceRun,
  item: SourceObservation,
  finishedAt: Date,
  closedObservedDay?: Day,
) {
  if (item.source !== run.sourceId)
    throw new Error('Source snapshot identity mismatch');
  const { externalId, title, officialUrl, taxonomyId, entity, ...evidence } =
    item;
  const [prior] = await tx
    .select()
    .from(sourceItems)
    .where(
      and(
        eq(sourceItems.sourceId, run.sourceId),
        eq(sourceItems.externalId, externalId),
      ),
    );
  const fields = {
    title,
    officialUrl,
    taxonomyId,
    entity,
    evidence,
    lastObservedAt: finishedAt,
  };
  const [row] = await tx
    .insert(sourceItems)
    .values({ sourceId: run.sourceId, externalId, ...fields })
    .onConflictDoUpdate({
      target: [sourceItems.sourceId, sourceItems.externalId],
      set: fields,
    })
    .returning({ id: sourceItems.id });
  if (!row) throw new Error('Source item write returned no identity');
  const itemId = row.id;
  const previous = await tx
    .select()
    .from(events)
    .where(eq(events.sourceItemId, itemId));
  const oldByType = new Map(previous.map((event) => [event.type, event]));
  const expected = expectedEvents(item);
  const silent = run.mode === 'silent';
  const facts: (typeof sourceChanges.$inferInsert)[] = [];
  function fact(type: EventType | null, version: number | null, details: Fact) {
    facts.push({
      ...details,
      runId: run.id,
      itemId,
      eventId: type ? itemId + ':' + type : null,
      factKey: (type ?? 'item') + ':' + details.kind,
      version,
      observedAt: finishedAt,
      silent,
      immediateEligible: !silent && notice(details.kind),
    });
  }
  let eventChanges = 0;
  for (const [type, next] of expected) {
    const old = oldByType.get(type);
    const id = itemId + ':' + type;
    if (!old) {
      const [last] = prior
        ? await tx
            .select({ version: max(sourceChanges.version) })
            .from(sourceChanges)
            .where(eq(sourceChanges.eventId, id))
        : [];
      const version = (last?.version ?? 0) + 1;
      await tx.insert(events).values({
        id,
        sourceItemId: itemId,
        type,
        scheduleVersion: version,
        ...next,
      });
      eventChanges += 1;
      const kind = initialFact(type);
      if (kind) fact(type, version, { kind, newDate: next.eventDate });
      continue;
    }
    const dateChanged = old.eventDate !== next.eventDate;
    const eligibilityChanged = old.schedulable !== next.schedulable;
    if (!dateChanged && !eligibilityChanged) continue;
    const version = old.scheduleVersion + 1;
    await tx
      .update(events)
      .set({ ...next, scheduleVersion: version })
      .where(eq(events.id, id));
    eventChanges += 1;
    if (dateChanged) {
      fact(type, version, {
        kind:
          type === 'consultation_close' ? 'closing_changed' : 'date_changed',
        oldDate: old.eventDate,
        newDate: next.eventDate,
      });
    }
    if (type === 'consultation_close' && eligibilityChanged) {
      const kind = next.schedulable
        ? 'reopened'
        : closedObservedDay && closedObservedDay < old.eventDate
          ? 'closed_early'
          : 'closed';
      fact(type, version, {
        kind,
        oldDate: old.eventDate,
        newDate: next.eventDate,
        oldState: old.schedulable ? 'active' : 'closed',
        newState: next.schedulable ? 'active' : 'closed',
      });
    }
  }
  const priorEffect = oldByType.get('effective');
  if (priorEffect && !expected.has('effective')) {
    await tx.delete(events).where(eq(events.id, priorEffect.id));
    eventChanges += 1;
    fact('effective', priorEffect.scheduleVersion + 1, {
      kind: 'effective_withdrawn',
      oldDate: priorEffect.eventDate,
      oldState: 'verified',
      newState: 'unknown',
    });
  }
  if (
    prior &&
    !facts.length &&
    (storedEvidenceChanged(prior.evidence, item) ||
      prior.taxonomyId !== taxonomyId)
  ) {
    fact(null, null, { kind: 'evidence_changed' });
  }
  if (facts.length) await tx.insert(sourceChanges).values(facts);
  return { itemId, events: eventChanges, changes: facts.length };
}

export async function commitCompleteSnapshot(
  client: PoolClient,
  run: StartedSourceRun,
  snapshot: CompleteSnapshot,
  finishedAt: Date,
): Promise<IngestCounts> {
  return sourceClientDb(client).transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    const [current] = await tx
      .select()
      .from(sourceRuns)
      .where(eq(sourceRuns.id, run.id))
      .for('update');
    if (current?.outcome === 'succeeded') return current.counts;
    if (current?.outcome !== 'running')
      throw new Error('Source run is no longer active');
    const counts = { items: snapshot.items.length, events: 0, changes: 0 };
    const ids = new Set<string>();
    const touched: string[] = [];
    for (const item of snapshot.items) {
      if (ids.has(item.externalId))
        throw new Error('Duplicate source item in snapshot');
      ids.add(item.externalId);
      const delta = await commitItem(
        tx,
        current,
        item,
        finishedAt,
        snapshot.closedObservedDays?.get(item.externalId),
      );
      counts.events += delta.events;
      counts.changes += delta.changes;
      if (delta.events || delta.changes) touched.push(delta.itemId);
    }
    await reconcileItems(tx, touched, finishedAt);
    await tx
      .update(sourceRuns)
      .set({
        outcome: 'succeeded',
        counts,
        finishedAt,
        warnings: snapshot.warnings,
      })
      .where(eq(sourceRuns.id, current.id));
    await tx
      .update(sources)
      .set({
        lastSuccessAt: finishedAt,
        lastAttemptAt: finishedAt,
        blockedUntil: null,
        coverage: snapshot.coverage,
      })
      .where(eq(sources.id, current.sourceId));
    if (current.requestId) {
      await tx
        .update(sourceFetchRequests)
        .set({ state: 'succeeded', finishedAt })
        .where(eq(sourceFetchRequests.id, current.requestId));
    }
    return counts;
  });
}

export async function finishIncompleteRun(
  client: PoolClient,
  run: StartedSourceRun,
  result: IncompleteSnapshot | { reason: 'internal' },
  finishedAt: Date,
): Promise<void> {
  await sourceClientDb(client).transaction(async (tx) => {
    const incomplete = 'complete' in result;
    const [updated] = await tx
      .update(sourceRuns)
      .set({
        outcome: incomplete ? 'incomplete' : 'failed',
        finishedAt,
        issue: result.reason,
        warnings: incomplete ? result.warnings : [],
      })
      .where(and(eq(sourceRuns.id, run.id), eq(sourceRuns.outcome, 'running')))
      .returning();
    if (!updated) return;
    await tx
      .update(sources)
      .set({
        lastAttemptAt: finishedAt,
        blockedUntil: incomplete ? result.retryAt : undefined,
      })
      .where(eq(sources.id, updated.sourceId));
    if (updated.requestId) {
      const exhausted = updated.attempt >= 2;
      await tx
        .update(sourceFetchRequests)
        .set({
          state: exhausted ? 'failed' : 'pending',
          claimedAt: null,
          finishedAt: exhausted ? finishedAt : null,
        })
        .where(eq(sourceFetchRequests.id, updated.requestId));
    }
  });
}
