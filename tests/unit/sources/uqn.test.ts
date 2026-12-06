import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  createPortalGet,
  PortalFailure,
} from '../../../src/modules/sources/http';
import { corroborateEffect, readUqn } from '../../../src/modules/sources/uqn';
import type { PortalGet } from '../../../src/modules/sources/types';

const fixture = (file: string) =>
  readFileSync(
    new URL('../../fixtures/sources/uqn/' + file, import.meta.url),
    'utf8',
  );
const publication = '2026-11-27';

it('flags both widget tabs becoming empty after a nonempty checkpoint', async () => {
  const empty = fixture('widget-in-force.json');
  const result = await readUqn(portal({ widget: empty }), { widgetCount: 1 });
  expect(result).toMatchObject({ complete: false, reason: 'empty' });
});

it('includes a newly observed row inserted between known RSS identities', async () => {
  const rss = fixture('rss.xml');
  const first = /<item>[\s\S]*?<\/item>/.exec(rss)?.[0];
  if (!first) throw Error('Missing RSS fixture item');
  const reordered = rss.replace(
    '</channel>',
    first.replaceAll('4002491', '4002492') +
      first.replaceAll('4002491', '4002490') +
      '</channel>',
  );
  const result = await readUqn(portal({ rss: reordered }), {
    rssIds: ['4002491', '4002490'],
  });
  expect(result).toMatchObject({
    complete: true,
    items: expect.arrayContaining([
      expect.objectContaining({ externalId: '4002492' }),
    ]),
  });
});

function portal(
  options: {
    detail?: string;
    detailText?: string;
    rss?: string;
    widget?: string;
    inForce?: string;
    missingPage?: boolean;
  } = {},
) {
  return vi.fn<PortalGet>((url) => {
    const path = url.pathname.toLowerCase();
    const page = url.searchParams.get('pgno');
    let body: string;
    if (path === '/rssfeed/21') body = options.rss ?? fixture('rss.xml');
    else if (path.startsWith('/decisions-and-regulations/'))
      body =
        options.detailText ?? fixture(options.detail ?? 'detail-4002491.html');
    else if (path.startsWith('/decisions/'))
      body = fixture(
        page === '2' ? 'listing-page-2.html' : 'listing-page-1.html',
      );
    else if (path === '/official-access')
      body = fixture('official-access.html');
    else if (path === '/api/widget/77/json' && page === '2')
      body = options.missingPage
        ? '<html>Oops</html>'
        : fixture('widget-page-2.json');
    else if (path === '/api/widget/77/json')
      body =
        url.searchParams.get('type') === 'قادمة'
          ? (options.widget ?? fixture('widget-upcoming.json'))
          : (options.inForce ?? fixture('widget-in-force.json'));
    else throw Error('Unmapped fixture');
    return Promise.resolve({
      status: 200,
      text: body,
      validators: { etag: '"detail"' },
    });
  });
}

it('starts with RSS, reconciles a listing and traverses both widget tabs', async () => {
  const get = portal();
  const result = await readUqn(get, { rssIds: ['4002400'] });
  expect(get.mock.calls[0]?.[0].pathname).toBe('/rssFeed/21');
  expect(
    get.mock.calls.some(
      ([url]) =>
        url.pathname === '/Decisions/rules-and-regulations' &&
        url.searchParams.get('pgno') === '2',
    ),
  ).toBe(true);
  expect(
    get.mock.calls
      .filter(([url]) => url.pathname === '/api/widget/77/json')
      .map(([url]) => [
        url.searchParams.get('type'),
        url.searchParams.get('pgno'),
      ]),
  ).toEqual([
    ['قادمة', '1'],
    ['قادمة', '2'],
    ['نافذة', '1'],
  ]);
  expect(result).toMatchObject({
    complete: true,
    coverage: { rssIds: ['4002491'] },
    items: [
      expect.objectContaining({
        externalId: '4002491',
        publication,
        taxonomyId: 'rules-and-regulations',
        effect: {
          state: 'verified',
          date: '2027-05-26',
          portalDateRaw: '26-05-2027 15:00',
          clause:
            '  يعمل بهذا القرار بعد مضي ١٨٠ يوماً من تاريخ نشره في الجريدة الرسمية.  ',
          reason: null,
        },
      }),
    ],
  });
  expect(JSON.stringify(result)).not.toContain('DO NOT RETAIN');
});

it.each([true, false])(
  'reconciles both category listings before completing: second overlap %s',
  async (overlap) => {
    const rss = fixture('rss.xml');
    const first = /<item>[\s\S]*?<\/item>/.exec(rss)?.[0];
    if (!first) throw Error('Missing RSS fixture item');
    const second = first
      .replaceAll('4002491', '4002494')
      .replace('لوائح وأنظمة', 'مراسيم ملكية');
    const fallback = portal({
      rss: rss.replace('</channel>', second + '</channel>'),
    });
    const get = vi.fn<PortalGet>(async (url, validators) =>
      url.pathname === '/decisions/royal-decrees'
        ? {
            status: 200,
            text:
              '<main><a href="/decisions-and-regulations/4002493">Gap</a>' +
              (overlap
                ? '<a href="/decisions-and-regulations/4002401">Prior</a>'
                : '') +
              '</main>',
            validators: {},
          }
        : fallback(url, validators),
    );
    const result = await readUqn(get, { rssIds: ['4002400', '4002401'] });
    expect(result).toMatchObject(
      overlap
        ? {
            complete: true,
            items: expect.arrayContaining([
              expect.objectContaining({ externalId: '4002493' }),
            ]),
          }
        : { complete: false, reason: 'partial' },
    );
  },
);

it.each([404, 410])(
  'skips a %s only on an optional retained detail and advances the audit cursor',
  async (status) => {
    const fallback = portal();
    const missing = createPortalGet('uqn', {
      userAgent: 'Roznama test (fixture@example.test)',
      fetch: vi.fn().mockResolvedValue(new Response(null, { status })),
      sleep: () => Promise.resolve(),
    });
    const get = vi.fn<PortalGet>((url, validators) =>
      url.pathname.endsWith('/4002490')
        ? missing(url, validators)
        : fallback(url, validators),
    );
    const result = await readUqn(get, { auditIds: ['4002490', '4002492'] });
    expect(result).toMatchObject({
      complete: true,
      items: [{ externalId: '4002491' }, { externalId: '4002492' }],
      coverage: { auditCursor: '4002492' },
    });
    const mandatoryFallback = portal({
      rss: fixture('rss.xml').replaceAll('4002491', '4002490'),
    });
    await expect(
      readUqn(
        (url, validators) =>
          url.pathname.endsWith('/4002490')
            ? missing(url, validators)
            : mandatoryFallback(url, validators),
        {},
      ),
    ).resolves.toMatchObject({ complete: false, reason: 'http_error' });
  },
);

it.each(['', 'قرار بشأن اللائحة. '])(
  'collects an optional-waw interval after %j and corroborates the date',
  async (prefix) => {
    const clause = 'ويعمل بها بعد مضي ١٨٠ يوماً من تاريخ نشرها.';
    const detailText = fixture('detail-4002491.html').replace(
      /<p>\s*يعمل بهذا القرار[^<]+<\/p>/u,
      `<p>${prefix}${clause}</p>`,
    );
    await expect(readUqn(portal({ detailText }), {})).resolves.toMatchObject({
      complete: true,
      items: [{ effect: { state: 'verified', clause, date: '2027-05-26' } }],
    });
  },
);

it('keeps current publications and other repairs when a stale detail returns 500', async () => {
  const fallback = portal();
  const first = await readUqn(fallback, {});
  const item = first.complete && first.items[0];
  if (!item || item.source !== 'uqn') throw Error('Missing UQN fixture');
  const failedId = '4002490';
  const repairedId = '4002492';
  const retained = new Map(
    [failedId, repairedId].map((externalId) => [
      externalId,
      {
        ...item,
        externalId,
        officialUrl: item.officialUrl.replace(item.externalId, externalId),
        detailParserVersion: 1,
      },
    ]),
  );
  const get: PortalGet = (url, validators) =>
    url.pathname.endsWith('/' + failedId)
      ? Promise.reject(new PortalFailure('upstream_error', undefined, 500))
      : fallback(url, validators);
  await expect(
    readUqn(get, { retained, auditIds: [failedId] }),
  ).resolves.toMatchObject({
    complete: true,
    warnings: expect.arrayContaining(['stale_detail_skipped']),
    items: [
      { externalId: item.externalId },
      { externalId: repairedId, detailParserVersion: 2 },
    ],
  });
  await expect(
    readUqn(get, {
      retained: new Map([...retained, [item.externalId, item]]),
      rssIds: [item.externalId],
      auditIds: [failedId],
    }),
  ).resolves.toMatchObject({
    complete: true,
    items: [{ externalId: repairedId }],
  });
});

it('rotates the bounded stale detail batch past repeated failures', async () => {
  const fallback = portal();
  const first = await readUqn(fallback, {});
  const item = first.complete && first.items[0];
  if (!item || item.source !== 'uqn') throw Error('Missing UQN fixture');
  const retained = new Map(
    Array.from({ length: 13 }, (_, index) => {
      const externalId = String(4002300 + index);
      return [
        externalId,
        {
          ...item,
          externalId,
          officialUrl: item.officialUrl.replace(item.externalId, externalId),
          detailParserVersion: 1,
        },
      ];
    }),
  );
  const get: PortalGet = (url, validators) =>
    /\/40023(?!12$)/u.test(url.pathname)
      ? Promise.reject(new PortalFailure('upstream_error', undefined, 500))
      : fallback(url, validators);
  const failed = await readUqn(get, { retained });
  expect(failed).toMatchObject({
    complete: true,
    coverage: { staleRepairCursor: '4002311' },
    items: [{ externalId: item.externalId }],
  });
  if (!failed.complete) throw Error('Missing completed snapshot');
  await expect(
    readUqn(get, {
      ...failed.coverage,
      retained: new Map([...retained, [item.externalId, item]]),
    }),
  ).resolves.toMatchObject({
    complete: true,
    items: [{ externalId: '4002312', detailParserVersion: 2 }],
  });
});

it('keeps PDF-only publication without opening the attachment', async () => {
  const get = portal({ detail: 'detail-pdf-only.html' });
  const result = await readUqn(get, {});
  expect(result).toMatchObject({
    complete: true,
    warnings: ['unknown_effect'],
    items: [
      { publication, effect: { state: 'unknown', date: null, clause: null } },
    ],
  });
  expect(get.mock.calls.some(([url]) => url.pathname.endsWith('.pdf'))).toBe(
    false,
  );
});

it('uses a matching committed detail projection when the server returns 304', async () => {
  const first = await readUqn(portal(), {});
  if (!first.complete || first.items[0]?.source !== 'uqn')
    throw Error('Missing fixture observation');
  const fallback = portal();
  const get = vi.fn<PortalGet>(async (url, validators) =>
    url.pathname.startsWith('/decisions-and-regulations/')
      ? { status: 304, text: null, validators: {} }
      : fallback(url, validators),
  );
  expect(
    await readUqn(get, {
      retained: new Map([['4002491', first.items[0]]]),
      auditIds: ['4002491'],
    }),
  ).toMatchObject({ complete: true });
  expect(
    get.mock.calls.find(([url]) => url.pathname.includes('4002491'))?.[1],
  ).toEqual({ etag: '"detail"' });
  expect(await readUqn(get, {})).toMatchObject({
    complete: false,
    reason: 'partial',
  });
});

it('retains unclassified dates and rejects malformed or empty traversals', async () => {
  const rss = fixture('rss.xml');
  const unknown = await readUqn(
    portal({
      rss: rss.replace('لوائح وأنظمة', 'غير مصنف'),
      detail: 'detail-on-publication.html',
    }),
    {},
  );
  expect(unknown).toMatchObject({
    complete: true,
    warnings: expect.arrayContaining(['unknown_taxonomy']),
    items: [{ taxonomyId: null }],
  });
  expect(await readUqn(portal({ missingPage: true }), {})).toMatchObject({
    complete: false,
  });
  expect(
    await readUqn(portal({ rss: '<rss><channel /></rss>' }), {}),
  ).toMatchObject({ complete: false, reason: 'empty' });
  expect(
    await readUqn(
      portal({
        rss: '<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss>&x;</rss>',
      }),
      {},
    ),
  ).toMatchObject({ complete: false });
  expect(
    await readUqn(
      portal({ rss: rss.replace('/4002491</link>', '/4002492</link>') }),
      {},
    ),
  ).toMatchObject({ complete: false });
});

it.each([
  [
    'يعمل بهذا القرار من تاريخ نشره في الجريدة الرسمية.',
    '27-11-2026 00:00',
    '2026-11-27',
    null,
  ],
  [
    'يعمل بهذا القرار اعتباراً من تاريخ نشره في الجريدة الرسمية.',
    '27-11-2026 00:00',
    '2026-11-27',
    null,
  ],
  [
    'يبدأ العمل بهذا القرار من تاريخ نشره.',
    '27-11-2026 00:00',
    '2026-11-27',
    null,
  ],
  [
    'يبدأ العمل بهذا القرار تدريجياً من تاريخ نشره.',
    '27-11-2026 00:00',
    null,
    'ambiguous',
  ],
  [
    'يعمل بهذا القرار اعتباراً من 26/05/2027م.',
    '26-05-2027 15:00',
    '2027-05-26',
    null,
  ],
  [
    'يعمل بهذا القرار اعتباراً من 30/07/1448هـ.',
    '08-01-2027 00:00',
    '2027-01-08',
    null,
  ],
  [
    'يعمل بهذا القرار بعد مضي ١٨٠ يوماً من تاريخ نشره.',
    '27-05-2027 15:00',
    null,
    'disagreement',
  ],
  ['يعمل بهذا القرار من تاريخ نشره.', null, null, 'missing'],
  [
    'يعمل بهذا القرار على مراحل من تاريخ نشره.',
    '27-11-2026 00:00',
    null,
    'ambiguous',
  ],
])(
  'corroborates clause %s only when it agrees with the portal day',
  (clause, raw, date, reason) => {
    expect(corroborateEffect(publication, raw, clause)).toMatchObject({
      clause,
      portalDateRaw: raw,
      date,
      reason,
    });
  },
);

it('keeps a category-segment permalink from a widget-only row', async () => {
  const slug = '/decisions-and-regulations/rules-and-regulations/4002499';
  const upcoming = fixture('widget-upcoming.json')
    .replace('/decisions-and-regulations/4002491', slug)
    .replace('4002491', '4002499');
  const inForce = upcoming
    .replace(`"permalink": "${slug}"`, '"permalink": null')
    .replace(/"paginator": "(?:[^"\\]|\\.)*"/, '"paginator": ""');
  const get = portal({ widget: upcoming, inForce });
  await readUqn(get, {});
  expect(
    get.mock.calls
      .map(([url]) => url.pathname)
      .filter((path) => path.endsWith('/4002499')),
  ).toEqual([slug]);
});

it('keeps the category-segment link from RSS as the official URL', async () => {
  const get = portal({
    rss: fixture('rss.xml').replace(
      '/decisions-and-regulations/4002491',
      '/decisions-and-regulations/rules-and-regulations/4002491',
    ),
  });
  const result = await readUqn(get, {});
  if (!result.complete) throw Error(result.reason);
  expect(result.items[0]).toMatchObject({
    externalId: '4002491',
    officialUrl:
      'https://www.uqn.gov.sa/decisions-and-regulations/rules-and-regulations/4002491',
  });
});

it('lets the live transport request a category-segment detail URL', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('ok'));
  const get = createPortalGet('uqn', {
    userAgent: 'Roznama test (fixture@example.test)',
    fetch,
    sleep: () => Promise.resolve(),
  });
  await get(
    new URL(
      'https://www.uqn.gov.sa/decisions-and-regulations/rules-and-regulations/4002491',
    ),
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('reads the live gazette breadcrumb, issuing entity, dual dates, and inline legal clause', async () => {
  const get = portal({
    rss: fixture('rss-live-4002570.xml'),
    detail: 'detail-4002570-live.html',
    widget: fixture('widget-in-force.json'),
  });
  const first = await readUqn(get, {});
  expect(first).toMatchObject({
    complete: true,
    warnings: ['unknown_effect'],
    items: [
      {
        externalId: '4002570',
        taxonomyId: 'authorities',
        detailTaxonomy: 'authorities',
        rssTaxonomy: null,
        entity: 'مجلس هيئة السوق المالية',
        publication: '2026-12-04',
        publicationRaw: { gregorian: '04-12-2026', hijri: '1448-6-24' },
        effect: { state: 'unknown', clause: 'ويُعمل بها من تاريخ نشرها.' },
      },
    ],
  });
  if (!first.complete) throw Error('Missing live baseline');
  const item = first.items[0];
  if (item?.source !== 'uqn') throw Error('Missing live item');
  const upgraded = await readUqn(get, {
    rssIds: ['4002570'],
    retained: new Map([
      [
        '4002570',
        {
          ...item,
          taxonomyId: null,
          detailTaxonomy: null,
          detailParserVersion: 1,
        },
      ],
    ]),
  });
  expect(upgraded).toMatchObject({
    complete: true,
    items: [{ taxonomyId: 'authorities', detailParserVersion: 2 }],
  });
  expect(
    get.mock.calls
      .filter(([url]) => url.pathname.endsWith('/4002570'))
      .at(-1)?.[1],
  ).toBeUndefined();
  expect(
    corroborateEffect('2026-12-04', '04-12-2026 00:00', item.effect.clause),
  ).toMatchObject({ state: 'verified', date: '2026-12-04' });
});
