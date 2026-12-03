import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LandingPreview } from '../../src/modules/landing/landing-preview';
import { getLandingPreview } from '../../src/modules/landing/preview-data';

it('gives each sample its own label, source and pair of dates', () => {
  expect(getLandingPreview().events).toStrictEqual([
    {
      id: 'effective',
      type: 'effective',
      day: '2027-02-09',
      title: 'تعديل لائحة تنظيمية',
      source: 'جريدة أم القرى',
      label: 'مثال',
      gregorian: 'الثلاثاء، 9 فبراير 2027',
      hijri: '2 رمضان 1448 هـ',
    },
    {
      id: 'closing-reminder',
      type: 'reminder',
      day: '2027-02-17',
      title: 'باقي 3 أيام على نهاية الاستطلاع',
      source: 'منصة استطلاع',
      label: 'مثال',
      gregorian: 'الأربعاء، 17 فبراير 2027',
      hijri: '10 رمضان 1448 هـ',
    },
    {
      id: 'consultation-close',
      type: 'consultation_close',
      day: '2027-02-20',
      title: 'مشروع لائحة لحماية المستهلك',
      source: 'منصة استطلاع',
      label: 'مثال',
      gregorian: 'السبت، 20 فبراير 2027',
      hijri: '13 رمضان 1448 هـ',
    },
  ]);
});

it('lays out the fixed month from Sunday and marks only sample dates', () => {
  const preview = getLandingPreview();
  const cells = preview.weeks.flat();
  expect(preview.monthLabel).toBe('فبراير 2027');
  expect(preview.weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7]);
  expect(cells[0]).toBeNull();
  expect(cells[1]?.day).toBe('2027-02-01');
  expect(cells[28]?.day).toBe('2027-02-28');
  expect(cells.slice(29)).toEqual(Array(6).fill(null));
  expect(cells.filter(Boolean)).toHaveLength(28);
  expect(
    cells.filter((cell) => cell?.eventCount).map((cell) => cell?.day),
  ).toEqual(['2027-02-09', '2027-02-17', '2027-02-20']);
  expect(cells[9]).toMatchObject({
    gregorianDay: 9,
    hijriDay: 2,
    eventCount: 1,
  });
});

it('announces the event count on all three marked dates', () => {
  const html = renderToStaticMarkup(createElement(LandingPreview));
  const cells = Array.from(
    html.matchAll(
      /<td data-sample-day="([^"]+)"[^>]*><span class="sr-only">([^<]+)<\/span>/g,
    ),
    ([, date, label]) => [date, label],
  );
  expect(cells).toEqual(
    expect.arrayContaining([
      ['2027-02-08', 'الاثنين، 8 فبراير 2027 · 1 رمضان 1448 هـ'],
      [
        '2027-02-09',
        'الثلاثاء، 9 فبراير 2027 · 2 رمضان 1448 هـ · عدد الأحداث: 1',
      ],
      [
        '2027-02-17',
        'الأربعاء، 17 فبراير 2027 · 10 رمضان 1448 هـ · عدد الأحداث: 1',
      ],
      [
        '2027-02-20',
        'السبت، 20 فبراير 2027 · 13 رمضان 1448 هـ · عدد الأحداث: 1',
      ],
    ]),
  );
});
