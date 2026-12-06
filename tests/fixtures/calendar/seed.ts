import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { addDays } from '../../../src/modules/sources/dates';
import { readSourceHealth } from '../../../src/modules/sources/runner';
import type {
  Day,
  EventType,
  SourceEvidence,
} from '../../../src/modules/sources/types';
import type { getDb } from '../../../src/server/db/client';
import {
  events,
  sourceChanges,
  sourceItems,
  sourceRuns,
  sources,
} from '../../../src/server/db/schema';

export type CalendarScenario =
  | 'populated'
  | 'recent-only'
  | 'historical-only'
  | 'upcoming-only'
  | 'empty'
  | 'stale'
  | 'empty-stale';

export function requiredFixture<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('The test fixture value is missing');
  return value;
}

export async function seedCalendar(
  db: ReturnType<typeof getDb>,
  {
    today,
    now,
    scenario,
    classification,
    demoTitles,
  }: {
    today: Day;
    now: Date;
    scenario: CalendarScenario;
    classification?: { gazette: string; consultation: string };
    demoTitles?: Readonly<Record<string, string>>;
  },
) {
  const previous = await db.select().from(sources);
  const slots = await readSourceHealth(db, now);
  const runIds: string[] = [];
  const itemIds: string[] = [];
  const records: Record<
    string,
    { id: string; title: string; day: Day; url: string }
  > = {};
  const degraded = scenario === 'stale' || scenario === 'empty-stale';
  await db.transaction(async (tx) => {
    for (const current of slots) {
      const stale = degraded && current.source === 'uqn';
      const success = stale
        ? new Date(now.getTime() - 20 * 3_600_000)
        : current.scheduledSlot;
      const runId = randomUUID();
      const attempt = new Date(now.getTime() - 1000);
      runIds.push(runId);
      await tx
        .insert(sourceRuns)
        .values({
          id: runId,
          sourceId: current.source,
          runKey: runId,
          attempt: 1,
          scheduledSlot: stale ? null : current.scheduledSlot,
          trigger: 'scheduled',
          mode: 'normal',
          outcome: 'succeeded',
          startedAt: success,
          finishedAt: success,
        })
        .onConflictDoNothing();
      if (stale) {
        const failed = randomUUID();
        runIds.push(failed);
        await tx.insert(sourceRuns).values({
          id: failed,
          sourceId: current.source,
          runKey: failed,
          attempt: 1,
          scheduledSlot: current.scheduledSlot,
          trigger: 'scheduled',
          mode: 'normal',
          outcome: 'incomplete',
          issue: 'partial',
          startedAt: attempt,
          finishedAt: attempt,
        });
      }
      await tx
        .update(sources)
        .set({
          lastSuccessAt: success,
          lastAttemptAt: stale ? attempt : success,
        })
        .where(eq(sources.id, current.source));
    }
    const gazetteCategory = classification?.gazette ?? 'rules-and-regulations';
    const consultationSector = classification?.consultation ?? '1';
    const clause = 'يُعمل به بعد مضي (180) يوماً من تاريخ نشره';
    async function item(
      name: string,
      evidence: SourceEvidence,
      taxonomyId: string | null,
      rows: [string, EventType, Day, boolean, number?][],
    ) {
      const itemId = demoTitles
        ? '00000000-0011-4000-8000-' +
          String(itemIds.length + 1).padStart(12, '0')
        : randomUUID();
      const title = demoTitles?.[name] ?? 'سجل اختباري ' + name;
      const url = 'https://official.invalid/ar/' + itemId;
      itemIds.push(itemId);
      if (demoTitles) {
        await tx.delete(sourceChanges).where(eq(sourceChanges.itemId, itemId));
        await tx.delete(events).where(eq(events.sourceItemId, itemId));
        await tx.delete(sourceItems).where(eq(sourceItems.id, itemId));
      }
      await tx.insert(sourceItems).values({
        id: itemId,
        sourceId: evidence.source,
        externalId: itemId,
        title,
        officialUrl: url,
        entity: 'جهة اختبارية',
        taxonomyId,
        evidence,
        lastObservedAt: now,
      });
      for (const [key, type, day, schedulable, scheduleVersion = 1] of rows) {
        const id = itemId + ':' + type;
        records[key] = { id, title, day, url };
        await tx.insert(events).values({
          id,
          sourceItemId: itemId,
          type,
          eventDate: day,
          schedulable,
          scheduleVersion,
        });
      }
      return itemId;
    }
    async function gazette(
      key: string,
      offset: number,
      taxonomy: string | null = gazetteCategory,
      effectOffset?: number,
      disagreement = false,
    ) {
      const publication = addDays(today, offset);
      const effect =
        effectOffset === undefined ? null : addDays(today, effectOffset);
      await item(
        key,
        {
          source: 'uqn',
          publication,
          publicationRaw: {
            rss: null,
            gregorian: null,
            hijri: null,
            published: null,
            modified: null,
            widget: null,
            widgetHijri: null,
          },
          detailParserVersion: 1,
          detailValidators: {},
          multipleClauses: false,
          effect: {
            state: effect ? 'verified' : 'unknown',
            date: effect,
            clause: disagreement || effect ? clause : null,
            portalDateRaw: disagreement ? '09-12-2026 00:00' : null,
            reason: disagreement ? 'disagreement' : effect ? null : 'missing',
          },
        },
        taxonomy,
        [
          [key, 'publication', publication, false],
          ...(effect
            ? [
                [key + 'Effect', 'effective', effect, true] as [
                  string,
                  EventType,
                  Day,
                  boolean,
                ],
              ]
            : []),
        ],
      );
    }
    async function consultation(
      key: string,
      start: number,
      end: number,
      state: 'active' | 'closed',
      allowComment: boolean,
      sector = consultationSector,
      revised = false,
    ) {
      const opening = addDays(today, start);
      const closing = addDays(today, end);
      const itemId = await item(
        key,
        {
          source: 'istitlaa',
          opening,
          closing,
          state,
          allowComment,
          portalStatus: state,
          hasResults: false,
          datesRaw: { startAr: '', endAr: '', startEn: null, endEn: null },
        },
        sector,
        [
          [key + 'Open', 'consultation_open', opening, false],
          [
            key + 'Close',
            'consultation_close',
            closing,
            state === 'active',
            revised ? 3 : 1,
          ],
        ],
      );
      if (revised) {
        const eventId = itemId + ':consultation_close';
        const runId = randomUUID();
        const observedAt = new Date(now.getTime() - 86_400_000);
        runIds.push(runId);
        await tx.insert(sourceRuns).values({
          id: runId,
          sourceId: 'istitlaa',
          runKey: runId,
          attempt: 1,
          trigger: 'manual',
          mode: 'normal',
          outcome: 'succeeded',
          startedAt: observedAt,
          finishedAt: observedAt,
        });
        const facts = [
          {
            kind: 'closing_changed',
            version: 1,
            oldDate: addDays(closing, -6),
            newDate: addDays(closing, -3),
          },
          {
            kind: 'closing_changed',
            version: 2,
            oldDate: addDays(closing, -3),
            newDate: closing,
          },
          { kind: 'reopened', version: 3, oldDate: closing, newDate: closing },
        ] as const;
        await tx.insert(sourceChanges).values(
          facts.map((fact) => ({
            ...fact,
            runId,
            itemId,
            eventId,
            factKey: fact.kind + ':' + String(fact.version),
            observedAt: now,
            silent: false,
            immediateEligible: true,
          })),
        );
      }
    }
    if (scenario === 'populated') {
      await gazette('todayA', 0);
      await gazette('todayB', 0);
      await gazette('known', -1, gazetteCategory, 0);
      await gazette('unknown', 1, gazetteCategory, undefined, true);
      await gazette('boundary', -30);
      await gazette('tooOld', -31);
      await gazette('otherMonth', 40);
      await gazette('unclassified', 2, null);
      await gazette('excluded', 2, 'royal-decrees');
      await consultation('sameDay', 0, 0, 'active', true);
      await consultation('disabled', -2, 3, 'active', false);
      await consultation('closed', -3, -1, 'closed', true);
      await consultation(
        'revision',
        0,
        7,
        'active',
        true,
        consultationSector,
        true,
      );
      await consultation('sector', 1, 3, 'active', true, '2');
    }
    if (scenario === 'recent-only') await gazette('yesterday', -1);
    if (scenario === 'historical-only') await gazette('tooOld', -31);
    if (scenario === 'upcoming-only' || scenario === 'stale')
      await gazette('tomorrow', 1);
  });
  return {
    records,
    today,
    async cleanup() {
      for (const id of itemIds) {
        await db.delete(sourceChanges).where(eq(sourceChanges.itemId, id));
        await db.delete(events).where(eq(events.sourceItemId, id));
        await db.delete(sourceItems).where(eq(sourceItems.id, id));
      }
      for (const id of runIds)
        await db.delete(sourceRuns).where(eq(sourceRuns.id, id));
      for (const { id, ...values } of previous)
        await db.update(sources).set(values).where(eq(sources.id, id));
    },
  };
}
