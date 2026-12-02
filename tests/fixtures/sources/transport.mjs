import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export function createPortalFixtureFetch(
  directory,
  { revision = false, strict = false } = {},
) {
  return async (input, init) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
    );
    const method =
      init?.method ?? (input instanceof Request ? input.method : 'GET');
    const route = routes.get(method + ' ' + url.href);
    if (!route) {
      if (strict) throw new Error('No route in the offline portal fixture');
      return new Response(null, { status: 404 });
    }
    if (route.status && route.status !== 200) return new Response(null, route);
    const path =
      directory instanceof URL
        ? new URL(route.file, directory)
        : resolve(directory, route.file);
    const data = await readFile(path);
    if (revision && /istitlaa\/active-(?:ar|en)-page-/.test(route.file)) {
      const body = JSON.parse(data);
      for (const row of body.projects) {
        if (row.IdUnique === 'fixture-1') {
          row.EndDate = route.file.includes('-ar-')
            ? '29/07/1448'
            : '07/01/2027';
        }
      }
      return new Response(JSON.stringify(body), route);
    }
    return new Response(data, route);
  };
}

const uqn = 'https://www.uqn.gov.sa';
const istitlaa = 'https://istitlaa.scbc.gov.sa';

const routes = new Map([
  ['GET ' + uqn + '/rssFeed/21', { file: './uqn/rss.xml' }],
  [
    'GET ' + uqn + '/decisions-and-regulations/4002491',
    { file: './uqn/detail-4002491.html', headers: { etag: '"fixture"' } },
  ],
  ...['قادمة', 'نافذة'].flatMap((tab) => [
    [
      'GET ' + uqn + '/official-access?' + new URLSearchParams({ type: tab }),
      { file: './uqn/official-access.html' },
    ],
    ...[1, ...(tab === 'قادمة' ? [2] : [])].map((page) => [
      'GET ' +
        uqn +
        '/api/widget/77/json?' +
        new URLSearchParams({
          image_thumbs: '400,600',
          ts: '1795737600',
          query: '',
          pgno: String(page),
          type: tab,
          subsection_id: '0',
        }),
      {
        file:
          './uqn/' +
          (page === 2
            ? 'widget-page-2.json'
            : tab === 'قادمة'
              ? 'widget-upcoming.json'
              : 'widget-in-force.json'),
      },
    ]),
  ]),
  [
    'GET ' +
      istitlaa +
      '/ar/_LAYOUTS/15/NCC.Rayak/NCCHandler.ashx?op=getAllSectorsAndAgencies',
    { file: './istitlaa/sectors-agencies.json' },
  ],
  ...['ar', 'en'].flatMap((lang) =>
    [false, true].flatMap((closed) =>
      (closed ? [1] : [1, 2]).map((page) => [
        'GET ' +
          istitlaa +
          '/_layouts/15/NCC.Rayak/NCCHandler.ashx?' +
          new URLSearchParams({
            op: 'searchProjectsByFiltersAdv',
            pageNum: String(page),
            pageSize: '5',
            projTitle: '',
            projISIC: '',
            sort: closed ? '1' : '0',
            projStatus: closed ? '1' : '2,3,5',
            projSector: '',
            projAgency: '',
            projTag: '',
            lang,
            projStartFrom: '',
            projStartTo: '',
          }),
        {
          file:
            './istitlaa/' +
            (closed ? 'closed-' + lang : 'active-' + lang + '-page-' + page) +
            '.json',
        },
      ]),
    ),
  ),
]);

export function portalFixtureFetch(input, init) {
  return createPortalFixtureFetch(new URL('.', import.meta.url))(input, init);
}
