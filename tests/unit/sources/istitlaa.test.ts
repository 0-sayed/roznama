import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { readIstitlaa } from '../../../src/modules/sources/istitlaa';
import type { PortalGet } from '../../../src/modules/sources/types';

const fixture = (name: string) =>
  readFileSync(
    new URL(
      '../../fixtures/sources/istitlaa/' + name + '.json',
      import.meta.url,
    ),
    'utf8',
  );
const today = '2026-12-12';
function portal(overrides: Record<string, string> = {}) {
  return vi.fn<PortalGet>((url) => {
    const params = url.searchParams;
    const lang = params.get('lang') ?? '';
    const name =
      params.get('op') === 'getAllSectorsAndAgencies'
        ? 'sectors-agencies'
        : params.get('projStatus') === '1'
          ? 'closed-' + lang
          : 'active-' + lang + '-page-' + (params.get('pageNum') ?? '');
    return Promise.resolve({
      status: 200,
      text: overrides[name] ?? fixture(name),
      validators: {},
    });
  });
}

it('joins stable identities across reordered pages and samples verified recent closures', async () => {
  const get = portal();
  const result = await readIstitlaa(get, { today });
  expect(result).toMatchObject({ complete: true });
  if (!result.complete) throw Error(result.reason);
  expect(result.items).toHaveLength(7);
  expect(result.items[0]).toMatchObject({
    externalId: 'fixture-1',
    title: 'استطلاع 1',
    taxonomyId: '1',
    opening: '2026-11-09',
    closing: '2027-01-08',
    state: 'active',
    datesRaw: {
      startAr: '٢٩/٠٥/١٤٤٨',
      endAr: '30/07/1448',
      startEn: '09/11/2026',
      endEn: '08/01/2027',
    },
  });
  expect(result.items.at(-1)).toMatchObject({
    externalId: 'fixture-7',
    state: 'closed',
    closing: '2026-12-09',
  });
  expect(
    get.mock.calls.filter(
      ([url]) => url.searchParams.get('projStatus') === '2,3,5',
    ),
  ).toHaveLength(4);
  expect(
    get.mock.calls.some(([url]) => url.searchParams.get('pageSize') === '5'),
  ).toBe(true);
});

it('falls back only for missing English dates in an independently coherent set', async () => {
  const missingRow = '{"projects":[],"TotalSearchResults":0}';
  const shortPage = fixture('active-en-page-1').replace(
    '"TotalSearchResults": "6"',
    '"TotalSearchResults": "5"',
  );
  const result = await readIstitlaa(portal({ 'active-en-page-1': shortPage }), {
    today,
  });
  if (!result.complete) throw Error(result.reason);
  expect(result.items[0]).toMatchObject({
    opening: '2026-11-09',
    closing: '2027-01-08',
    datesRaw: { startEn: null, endEn: null },
  });
  const noEnglish = await readIstitlaa(
    portal({ 'active-en-page-1': missingRow }),
    { today },
  );
  expect(noEnglish).toMatchObject({
    complete: true,
    items: expect.arrayContaining([
      expect.objectContaining({ closing: '2027-01-08' }),
    ]),
  });
  const disputed = fixture('active-en-page-2').replace(
    '08/01/2027',
    '09/01/2027',
  );
  expect(
    await readIstitlaa(portal({ 'active-en-page-2': disputed }), { today }),
  ).toMatchObject({ complete: false, reason: 'invalid_date' });
});

it.each([
  ['active-ar-page-1', '{"projects":[],"TotalSearchResults":0}', 'empty'],
  [
    'active-ar-page-1',
    '{"projects":[],"TotalSearchResults":"6rows"}',
    'malformed',
  ],
  ['active-ar-page-2', '{"projects":[],"TotalSearchResults":6}', 'partial'],
  [
    'active-en-page-2',
    fixture('active-en-page-2').replace('"6"', '"7"'),
    'partial',
  ],
  [
    'active-en-page-2',
    fixture('active-en-page-2').replace('fixture-1', 'fixture-6'),
    'partial',
  ],
  [
    'active-en-page-2',
    fixture('active-en-page-2').replace('fixture-1', 'fixture-9'),
    'partial',
  ],
  [
    'active-ar-page-2',
    fixture('active-ar-page-2').replace('30/07/1448', '30/06/1448'),
    'invalid_date',
  ],
  [
    'closed-ar',
    fixture('closed-ar').replace('fixture-7', 'fixture-6'),
    'partial',
  ],
])('rejects bad %s coverage', async (name, body, reason) => {
  expect(await readIstitlaa(portal({ [name]: body }), { today })).toMatchObject(
    { complete: false, reason },
  );
});

it('keeps dates and a warning for verified unclassified projects', async () => {
  const result = await readIstitlaa(
    portal({
      'active-ar-page-2': fixture('active-ar-page-2').replace(
        '"SectorId": 1',
        '"SectorId": 99',
      ),
    }),
    { today },
  );
  expect(result).toMatchObject({
    complete: true,
    warnings: ['unknown_taxonomy'],
    items: expect.arrayContaining([
      expect.objectContaining({
        externalId: 'fixture-6',
        taxonomyId: null,
        closing: '2027-01-08',
      }),
    ]),
  });
});

it('skips unrelated verified old closures before inspecting their details, and retains tracked closures', async () => {
  const today = '2027-02-01';
  const malformedDetails = fixture('closed-ar').replace(
    '/ar/Pages/',
    '/en/Pages/',
  );
  const ignored = await readIstitlaa(
    portal({ 'closed-ar': malformedDetails }),
    { today },
  );
  expect(ignored).toMatchObject({ complete: true });
  if (!ignored.complete) throw Error(ignored.reason);
  expect(
    ignored.items.some(({ externalId }) => externalId === 'fixture-7'),
  ).toBe(false);
  const context = { today, trackedActive: new Set(['fixture-7']) };
  await expect(readIstitlaa(portal(), context)).resolves.toMatchObject({
    complete: true,
    items: expect.arrayContaining([
      expect.objectContaining({ externalId: 'fixture-7', state: 'closed' }),
    ]),
  });
  await expect(
    readIstitlaa(portal({ 'closed-ar': malformedDetails }), context),
  ).resolves.toMatchObject({ complete: false, reason: 'invalid_url' });
  await expect(
    readIstitlaa(
      portal({
        'closed-ar': fixture('closed-ar').replace('29/06/1448', '99/06/1448'),
      }),
      { today },
    ),
  ).resolves.toMatchObject({ complete: false, reason: 'invalid_date' });
});

it.each([
  ['2026-12-08T20:59:59.999Z', '2026-12-08'],
  ['2026-12-08T21:00:00.000Z', '2026-12-09'],
])(
  'records the Riyadh day of the Arabic closed page at %s',
  async (instant, day) => {
    let clock = new Date(instant);
    const fallback = portal();
    const get: PortalGet = (url, validators) => {
      if (
        url.searchParams.get('projStatus') === '1' &&
        url.searchParams.get('lang') === 'en'
      ) {
        clock = new Date('2026-12-08T21:01:00.000Z');
      }
      return fallback(url, validators);
    };
    const result = await readIstitlaa(get, {
      today: '2026-12-08',
      now: () => clock,
    });
    expect(result).toMatchObject({
      complete: true,
      closedObservedDays: new Map([['fixture-7', day]]),
    });
  },
);

it('reads boolean flags that the portal sends as True or False text', async () => {
  const page = fixture('active-ar-page-1')
    .replaceAll('"HasResults": false', '"HasResults": "False"')
    .replace('"AllowComment": true', '"AllowComment": "True"');
  const result = await readIstitlaa(portal({ 'active-ar-page-1': page }), {
    today,
  });
  if (!result.complete) throw Error(result.reason);
  expect(result.items[0]).toMatchObject({
    hasResults: false,
    allowComment: true,
  });
});
