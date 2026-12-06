import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { calendarCopy } from '../../src/modules/calendar/copy';
import { eventDetail } from '../../src/modules/calendar/event-detail';
import type { CalendarEvent } from '../../src/modules/calendar/repository';
import { EventDetail } from '../../src/modules/calendar/ui/event-detail';
import type { SourceEvidence } from '../../src/modules/sources/types';

vi.mock('../../src/modules/theme/controls', () => ({
  ThemeToggle: () => null,
}));

const today = '2026-12-02';
const clause = 'يُعمل به بعد مضي (180) يوماً من تاريخ نشره';
const officialUrl = 'https://official.invalid/record';

function record(
  type: CalendarEvent['type'],
  evidence: SourceEvidence,
): CalendarEvent {
  return {
    id: 'id:' + type,
    type,
    evidence,
    source: evidence.source,
    day: today,
    title: 'عنوان رسمي',
    entity: 'جهة رسمية',
    taxonomyId: evidence.source === 'uqn' ? 'rules-and-regulations' : '1',
    officialUrl,
    lastObservedAt: new Date('2026-12-01T00:00:00Z'),
    scheduleVersion: 1,
    schedulable: true,
    closingChange: null,
  };
}

function gazette(
  effect: Extract<SourceEvidence, { source: 'uqn' }>['effect'],
): SourceEvidence {
  return {
    source: 'uqn',
    publication: today,
    effect,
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
  };
}

test('displays a verified effect clause and a verified publication day', () => {
  const known = gazette({
    state: 'verified',
    date: today,
    reason: null,
    portalDateRaw: null,
    clause,
  });
  const effect = eventDetail(record('effective', known), today, []);
  const html = renderToStaticMarkup(
    createElement(EventDetail, { detail: effect }),
  );
  for (const label of [
    'عنوان رسمي',
    'طوال اليوم',
    'هـ',
    'جريدة أم القرى',
    'لوائح وأنظمة',
    'جهة رسمية',
    '«' + clause + '»',
    calendarCopy.detail.disclaimer,
  ]) {
    expect(html).toContain(label);
  }
  expect(effect.official).toEqual({
    href: officialUrl,
    label: calendarCopy.detail.official.uq,
  });
  expect(
    JSON.stringify(eventDetail(record('publication', known), today, []).rows),
  ).toContain('(من تاريخ النشر)');
});

test('keeps D19 evidence and portal date separate from the unknown legal date', () => {
  const evidence = gazette({
    state: 'unknown',
    date: null,
    reason: 'disagreement',
    portalDateRaw: '09-12-2026 00:00',
    clause,
  });
  const view = eventDetail(record('publication', evidence), today, [
    { leadDays: 1, day: today },
  ]);
  expect(view.rows).toEqual(
    expect.arrayContaining([
      { label: 'النفاذ', values: ['غير محدد في النص'] },
      { label: 'أساس التاريخ', values: ['«' + clause + '»'] },
      {
        label: 'تاريخ البوابة',
        values: ['09-12-2026 00:00'],
        direction: 'ltr',
      },
    ]),
  );
  expect(view.rows.some(({ label }) => label === 'التذكيرات')).toBe(false);
});

test.each([
  ['active', true, 'participate'],
  ['active', false, 'openProject'],
  ['closed', true, 'openProject'],
] as const)(
  'uses verified participation for %s / %s',
  (state, allowComment, action) => {
    const source: SourceEvidence = {
      source: 'istitlaa',
      opening: '2026-12-30',
      closing: '2027-01-04',
      state,
      allowComment,
      portalStatus: state,
      hasResults: false,
      datesRaw: { startAr: '', endAr: '', startEn: null, endEn: null },
    };
    const opening = eventDetail(record('consultation_open', source), today, []);
    const closing = eventDetail(
      {
        ...record('consultation_close', source),
        closingChange: { oldDay: '2026-11-29', newDay: today },
      },
      today,
      [{ leadDays: 1, day: '2026-12-01' }],
    );
    expect(opening.official).toEqual({
      href: officialUrl,
      label: calendarCopy.detail.official[action],
    });
    expect(
      opening.rows.find(({ label }) => label === 'فترة الاستطلاع')?.values,
    ).toEqual([
      expect.stringContaining('2026'),
      expect.stringContaining('2027'),
    ]);
    expect(
      closing.rows.find(({ label }) => label === 'تغيّر الموعد')?.values,
    ).toHaveLength(2);
    expect(JSON.stringify(closing.rows)).toContain('24 ساعة');
  },
);
