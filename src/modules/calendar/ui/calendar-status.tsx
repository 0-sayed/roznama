import type { readSourceHealth } from '../../sources/runner';
import { calendarCopy } from '../copy';
import { syncDate } from '../dates';

type StoredHealth = Awaited<ReturnType<typeof readSourceHealth>>[number];
type SourceHealth = Pick<
  StoredHealth,
  'source' | 'lastSuccessAt' | 'stale' | 'schedule'
> & {
  lastRun: Pick<
    NonNullable<StoredHealth['lastRun']>,
    'outcome' | 'startedAt' | 'finishedAt'
  > | null;
};
type Health = readonly SourceHealth[];

function healthLabel({
  lastSuccessAt,
  lastRun,
  stale,
  schedule,
}: SourceHealth) {
  const failed =
    lastRun &&
    ['failed', 'incomplete', 'interrupted'].includes(lastRun.outcome) &&
    (lastSuccessAt === null ||
      (lastRun.finishedAt ?? lastRun.startedAt) > lastSuccessAt);
  if (failed) return 'تعذّر تحديث المصدر';
  if (!lastSuccessAt) return 'لم تتم المزامنة بعد';
  if (stale) return 'تحديث المصدر قديم';
  if (schedule === 'missed') return 'فات موعد تحديث المصدر';
  if (schedule === 'late') return 'تأخر تحديث المصدر';
  return null;
}

export function calendarHealthy(sources: Health) {
  return (
    sources.length > 0 &&
    sources.every((source) => healthLabel(source) === null)
  );
}

export function CalendarStatus({ sources }: { sources: Health }) {
  return (
    <section className="calendar-status" aria-label="آخر تحديث للمصادر">
      <p>آخر تحديث للمصادر</p>
      <ul>
        {sources.map((source) => {
          const problem = healthLabel(source);
          return (
            <li key={source.source} data-degraded={problem !== null}>
              <span className="calendar-status-dot" aria-hidden="true" />
              <span>
                {
                  calendarCopy.detail.sources[
                    source.source === 'uqn' ? 'uq' : 'is'
                  ]
                }
              </span>
              {source.lastSuccessAt && (
                <time dateTime={source.lastSuccessAt.toISOString()}>
                  {syncDate(source.lastSuccessAt)}
                </time>
              )}
              {problem && (
                <span className="calendar-status-problem">{problem}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
