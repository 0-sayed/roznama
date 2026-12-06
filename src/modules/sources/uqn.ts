import { load } from 'cheerio/slim';
import { SaxesParser } from 'saxes';
import {
  addDays,
  fromUmmAlQura,
  normalizeDigits,
  parseGregorian,
} from './dates';
import {
  incomplete,
  PortalFailure,
  portalOrigins,
  portalRecord as record,
  uqnDetailPath,
} from './http';
import { gazetteCategories } from './taxonomy';
import type {
  Day,
  EffectEvidence,
  PortalGet,
  SnapshotResult,
  SourceCoverage,
  SourceWarning,
  UqnObservation,
} from './types';

const origin = portalOrigins.uqn;
const categoryIds = new Map<string, string>(
  gazetteCategories.map(({ id, label }) => [label, id]),
);
const detailPath = uqnDetailPath;
const rssFields = new Set(['guid', 'link', 'title', 'pubDate', 'category']);
const tabs = ['قادمة', 'نافذة'] as const;
const detailParserVersion = 2;
const effectStart =
  /^(?:(?:يعمل|يبدأ العمل) بهذا (?:القرار|النظام|المرسوم)|(?:يعمل|يبدأ العمل) بهذه (?:اللائحة|القواعد)|و?يعمل بها|يدخل (?:هذا القرار|هذا النظام|هذا المرسوم) حيز النفاذ|تدخل هذه اللائحة حيز النفاذ)\s+/u;
const publicationEnd = /^(?:من )?تاريخ نشر(?:ه|ها)(?: في الجريدة الرسمية)?$/u;

interface RssRow {
  id: string;
  link: string;
  date: string;
  publication: Day;
  category: string | null;
}

interface WidgetRow {
  publication: Day | null;
  publicationRaw: string | null;
  hijriRaw: string | null;
  portalDate: string | null;
  link: string | null;
}

interface UqnReadContext extends SourceCoverage {
  retained?: ReadonlyMap<string, UqnObservation>;
  auditIds?: readonly string[];
}

function required<T>(
  value: T | null | undefined,
  code: 'malformed' | 'partial' = 'malformed',
): T {
  if (value == null || value === '') throw new PortalFailure(code);
  return value;
}

function raw(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function canonical(input: string) {
  const url = new URL(input, origin);
  const id = detailPath.exec(url.pathname)?.[1];
  if (url.origin !== origin || url.username || url.password || !id)
    throw new PortalFailure('invalid_url');
  return { id, link: origin + url.pathname };
}

function parseRss(text: string): RssRow[] {
  const stack: string[] = [];
  const rows: RssRow[] = [];
  const ids = new Set();
  const guids = new Set();
  const document = { channel: false };
  let item: Record<string, string> | undefined;
  const parser = new SaxesParser();
  parser.on('doctype', () => {
    throw new PortalFailure('malformed');
  });
  parser.on('opentag', ({ name }) => {
    stack.push(name);
    const path = stack.join('/');
    if (path === 'rss/channel') document.channel = true;
    if (path === 'rss/channel/item') item = {};
  });
  const capture = (value: string) => {
    const field = stack[3];
    if (item && stack.length === 4 && field && rssFields.has(field))
      item[field] = (item[field] ?? '') + value;
  };
  parser.on('text', capture);
  parser.on('cdata', capture);
  parser.on('closetag', () => {
    if (item && stack.join('/') === 'rss/channel/item') {
      const { id, link } = canonical(required(item.link?.trim()));
      const guid = required(item.guid?.trim());
      const guidId = /^\d+$/.test(guid)
        ? guid
        : (detailPath.exec(guid)?.[1] ??
          (/^https?:/i.test(guid) ? canonical(guid).id : null));
      if ((guidId && guidId !== id) || ids.has(id) || guids.has(guid))
        throw new PortalFailure('partial');
      const date = required(item.pubDate);
      const publication = required(parseGregorian(date, 'rss'));
      required(item.title?.trim());
      rows.push({
        id,
        link,
        date,
        publication,
        category: categoryIds.get(item.category?.trim() ?? '') ?? null,
      });
      ids.add(id);
      guids.add(guid);
      item = undefined;
    }
    stack.pop();
  });
  parser.write(text).close();
  if (!document.channel) throw new PortalFailure('malformed');
  if (!rows.length) throw new PortalFailure('empty');
  return rows;
}

function normalizeClause(clause: string) {
  return normalizeDigits(clause)
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function clauseDay(publication: Day, clause: string): Day | null {
  const normalized = normalizeClause(clause).replace(/[.。]$/u, '');
  const body = normalized.replace(effectStart, '');
  if (body === normalized) return null;
  if (publicationEnd.test(body.replace(/^اعتبارا من /u, 'من ')))
    return publication;
  const exact =
    /^(?:اعتبارا من|من)\s+(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})\s*(هـ|ه|م)?$/u.exec(
      body,
    );
  if (exact?.[1]) {
    if (exact[2] === 'هـ' || exact[2] === 'ه') return fromUmmAlQura(exact[1]);
    return parseGregorian(exact[1], exact[1].includes('/') ? 'dmy' : 'iso');
  }
  const interval =
    /^بعد (?:مضي |انقضاء |مرور )?\(?(\d{1,4})\)? (?:يوما|يوم)\s+(.+)$/u.exec(
      body,
    );
  return interval?.[2] && publicationEnd.test(interval[2])
    ? addDays(publication, Number(interval[1]))
    : null;
}

export function corroborateEffect(
  publication: Day,
  portalDateRaw: string | null,
  clause: string | null,
): EffectEvidence {
  const candidate = portalDateRaw
    ? parseGregorian(portalDateRaw, 'widget')
    : null;
  const declared = clause ? clauseDay(publication, clause) : null;
  const reason =
    !portalDateRaw || !clause
      ? 'missing'
      : !candidate || !declared
        ? 'ambiguous'
        : candidate !== declared
          ? 'disagreement'
          : null;
  return {
    state: reason ? 'unknown' : 'verified',
    date: reason ? null : candidate,
    clause,
    portalDateRaw,
    reason,
  };
}

async function textOf(get: PortalGet, url: URL): Promise<string> {
  return required((await get(url)).text, 'partial');
}

function positivePage(raw: string | null) {
  return raw && /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw))
    ? Number(raw)
    : null;
}

async function reconcileListing(
  get: PortalGet,
  rss: RssRow[],
  prior: Set<string>,
  candidates: Map<string, RssRow | null>,
  listingLinks: Map<string, string>,
) {
  const categories = [
    ...new Set(rss.flatMap((row) => (row.category ? [row.category] : []))),
  ];
  if (!categories.length) throw new PortalFailure('partial');
  for (const category of categories.slice(0, 2)) {
    let found = false;
    let url = new URL('/decisions/' + category, origin);
    for (let page = 1; ; page += 1) {
      const $ = load(await textOf(get, url));
      const links = $('main a[href]')
        .map((_, element) => $(element).attr('href'))
        .get()
        .map((href) => new URL(href, origin))
        .filter((link) => detailPath.test(link.pathname));
      if (!links.length) throw new PortalFailure('partial');
      for (const href of links) {
        const { id, link } = canonical(href.href);
        if (prior.has(id)) {
          found = true;
          break;
        }
        if (!candidates.has(id)) candidates.set(id, null);
        if (!listingLinks.has(id)) listingLinks.set(id, link);
      }
      if (found) break;
      const next = $('a[rel="next"]').first().attr('href');
      if (!next) break;
      const target = new URL(next, url);
      if (
        page >= 2 ||
        target.pathname.toLowerCase() !== url.pathname.toLowerCase() ||
        target.origin !== origin ||
        positivePage(target.searchParams.get('pgno')) !== page + 1
      ) {
        throw new PortalFailure('partial');
      }
      url = target;
    }
    if (!found) throw new PortalFailure('partial');
  }
}

function widgetDay(value: string | null) {
  if (!value) return null;
  return (
    parseGregorian(value, 'iso') ??
    parseGregorian(value, 'detail') ??
    parseGregorian(value, 'dmy') ??
    (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
      ? parseGregorian(value.slice(0, 10), 'iso')
      : null)
  );
}

async function readWidgets(get: PortalGet) {
  const rows = new Map<string, WidgetRow>();
  for (const tab of tabs) {
    const shell = new URL('/official-access', origin);
    shell.searchParams.set('type', tab);
    const html = await textOf(get, shell);
    const $ = load(html);
    const ts = required(
      $('[data-widget-id="77"]').first().attr('data-ts') ??
        /["']?ts["']?\s*[:=]\s*["']?(\d{6,})/.exec(html)?.[1],
    );
    if (!/^\d+$/.test(ts)) throw new PortalFailure('malformed');
    const seen = new Set<string>();
    for (let page = 1; ; page += 1) {
      const target = new URL('/api/widget/77/json', origin);
      target.search = new URLSearchParams({
        image_thumbs: '400,600',
        ts,
        query: '',
        pgno: String(page),
        type: tab,
        subsection_id: '0',
      }).toString();
      const outer = record(JSON.parse(await textOf(get, target)) as unknown);
      const payload = record(record(outer.widget_data).widget_data_info);
      if (
        !Array.isArray(payload.articles) ||
        typeof payload.paginator !== 'string'
      )
        throw new PortalFailure('malformed');
      for (const value of payload.articles as unknown[]) {
        const row = record(value);
        const permalink = raw(row.permalink);
        const linked = permalink ? canonical(permalink) : null;
        const linkId = linked?.id ?? null;
        const articleId = row.cms_article_id;
        if (
          articleId != null &&
          typeof articleId !== 'number' &&
          typeof articleId !== 'string'
        ) {
          throw new PortalFailure('malformed');
        }
        const rawId = articleId == null ? null : String(articleId);
        const id = required(rawId ?? linkId);
        if (!/^\d+$/.test(id) || (linkId && linkId !== id) || seen.has(id))
          throw new PortalFailure('partial');
        seen.add(id);
        const custom = record(
          JSON.parse(required(raw(row.article_custom_fields))) as unknown,
        );
        if (
          custom.start_date != null &&
          (!Array.isArray(custom.start_date) ||
            (custom.start_date[0] != null &&
              typeof custom.start_date[0] !== 'string'))
        )
          throw new PortalFailure('malformed');
        const portalDate = Array.isArray(custom.start_date)
          ? raw(custom.start_date[0])
          : null;
        const reportedPublication =
          raw(row.publish_time) ?? raw(row.gregorian_date);
        const publication = widgetDay(reportedPublication);
        const old = rows.get(id);
        if (
          old &&
          (old.portalDate !== portalDate || old.publication !== publication)
        )
          throw new PortalFailure('partial');
        rows.set(id, {
          publication,
          publicationRaw: reportedPublication,
          hijriRaw: raw(row.hijri_date),
          portalDate,
          link: linked?.link ?? old?.link ?? null,
        });
      }
      const paginator = load(payload.paginator);
      const forward = paginator('a[href]')
        .map((_, anchor) => {
          const href = required(paginator(anchor).attr('href'));
          const next = new URL(href, target);
          const number = positivePage(next.searchParams.get('pgno'));
          if (
            number &&
            (next.origin !== origin ||
              (next.searchParams.has('type') &&
                next.searchParams.get('type') !== tab))
          )
            throw new PortalFailure('partial');
          return number ?? 0;
        })
        .get()
        .filter((number) => number > page);
      if (!forward.length) break;
      if (page >= 3 || !forward.includes(page + 1) || !payload.articles.length)
        throw new PortalFailure('partial');
    }
  }
  return rows;
}

function metadata(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return (value as unknown[]).flatMap(metadata);
  if (!value || typeof value !== 'object') return [];
  const node = record(value);
  return [
    'datePublished' in node ? [node] : [],
    Array.isArray(node['@graph']) ? metadata(node['@graph']) : [],
  ].flat();
}

async function detail(
  get: PortalGet,
  id: string,
  rss: RssRow | null,
  widget: WidgetRow | undefined,
  old: UqnObservation | undefined,
  link?: string,
): Promise<UqnObservation> {
  const officialUrl =
    rss?.link ??
    widget?.link ??
    link ??
    old?.officialUrl ??
    origin + '/decisions-and-regulations/' + id;
  const previous = old?.officialUrl === officialUrl ? old : undefined;
  const matching =
    previous?.detailParserVersion === detailParserVersion
      ? previous
      : undefined;
  const response = await get(new URL(officialUrl), matching?.detailValidators);
  if (response.status === 304) {
    if (
      !matching ||
      (!matching.detailValidators.etag &&
        !matching.detailValidators.lastModified)
    )
      throw new PortalFailure('partial');
    if (
      (rss && rss.publication !== matching.publication) ||
      (widget?.publication && widget.publication !== matching.publication)
    )
      throw new PortalFailure('partial');
    return {
      ...matching,
      taxonomyId:
        matching.detailTaxonomy ?? (rss ? rss.category : matching.taxonomyId),
      rssTaxonomy: rss ? rss.category : matching.rssTaxonomy,
      publicationRaw: {
        ...matching.publicationRaw,
        rss: rss?.date ?? matching.publicationRaw.rss,
        widget: widget ? widget.publicationRaw : matching.publicationRaw.widget,
        widgetHijri: widget
          ? widget.hijriRaw
          : matching.publicationRaw.widgetHijri,
      },
      detailValidators: {
        ...matching.detailValidators,
        ...Object.fromEntries(
          Object.entries(response.validators).filter(
            ([, value]) => value !== undefined,
          ),
        ),
      },
      effect: widget
        ? makeEffect(
            matching.publication,
            widget.portalDate,
            matching.effect.clause,
            matching.multipleClauses,
          )
        : matching.effect,
    };
  }
  const $ = load(response.text);
  const title = required($('main article h1, main h1').first().text().trim());
  const nodes = $('script[type="application/ld+json"]')
    .toArray()
    .flatMap((node) => metadata(JSON.parse($(node).text()) as unknown));
  const published = nodes.map((node) => required(raw(node.datePublished)));
  const meta = raw(
    $('meta[property="article:published_time"]').attr('content'),
  );
  if (meta) published.push(meta);
  const printedDates = $(
    '.ummalqura-article-details .meta-wrapper .date-item span',
  )
    .first()
    .text()
    .trim();
  const visibleDates =
    /^(\d{4})-(\d{1,2})-(\d{1,2})\s+الموافق\s+(\d{2}-\d{2}-\d{4})$/u.exec(
      normalizeDigits(printedDates),
    );
  const gregorian =
    raw(
      $('main time[datetime], main [data-calendar="gregorian"]')
        .first()
        .attr('datetime') ??
        $('main [data-calendar="gregorian"]').first().text(),
    ) ??
    visibleDates?.[4] ??
    null;
  const taggedHijri = raw($('main [data-calendar="hijri"]').first().text());
  const hijri = taggedHijri ?? visibleDates?.slice(1, 4).join('-') ?? null;
  const hijriDmy =
    taggedHijri ??
    (visibleDates
      ? [
          visibleDates[3]?.padStart(2, '0'),
          visibleDates[2]?.padStart(2, '0'),
          visibleDates[1],
        ].join('/')
      : null);
  const days = published.map((value) =>
    required(parseGregorian(value, 'detail')),
  );
  if (gregorian)
    days.push(
      required(
        parseGregorian(gregorian, 'iso') ??
          parseGregorian(gregorian.replaceAll('-', '/'), 'dmy'),
      ),
    );
  if (hijriDmy) days.push(required(fromUmmAlQura(hijriDmy)));
  const publication = required(days[0]);
  if (
    days.some((day) => day !== publication) ||
    (rss && rss.publication !== publication) ||
    (widget?.publication && widget.publication !== publication)
  )
    throw new PortalFailure('partial');
  const category = $(
    'main nav a[href], .ummalqura-article-details .widget-title a.breadcrumbs-section[href]',
  )
    .toArray()
    .map((element) => {
      const anchor = $(element);
      const url = URL.parse(anchor.attr('href') ?? '', origin);
      const slug =
        url?.origin === origin &&
        /^\/decisions\/([a-z-]+)\/?$/iu.exec(url.pathname)?.[1]?.toLowerCase();
      if (slug && gazetteCategories.some(({ id }) => id === slug)) return slug;
      return categoryIds.get(anchor.text().trim());
    })
    .find((id) => id !== undefined);
  const clauses = $(
    'main article .article-body p, main article .article-body li, main article [data-legal-content] p, .ummalqura-article-details #article-content :is(p, li)',
  )
    .map((_, node) => $(node).text())
    .get()
    .flatMap((text) => {
      const value = text.trim();
      const normalized = normalizeClause(value);
      if (
        effectStart.test(normalized) ||
        /^(?:يعمل|يدخل|تدخل|يبدأ)\s/u.test(value)
      )
        return [text];
      const trailing = /[.،»]\s*(و?يُ?عمل بها\s+[^.。]+[.。]?)$/u.exec(
        value,
      )?.[1];
      return trailing && effectStart.test(normalizeClause(trailing))
        ? [trailing]
        : [];
    });
  const subtitle = $('.ummalqura-article-details .article-subtitle')
    .first()
    .text()
    .trim();
  const entity =
    /^(?:قرار|أمر)\s+([^()]{2,100}?)\s+رقم\s*\(/u.exec(subtitle)?.[1] ?? null;
  const clause = clauses[0] ?? null;
  const portalDate = widget
    ? widget.portalDate
    : previous?.publication === publication && previous.effect.clause === clause
      ? previous.effect.portalDateRaw
      : null;
  const multipleClauses = clauses.length > 1;
  const effect = makeEffect(publication, portalDate, clause, multipleClauses);
  return {
    source: 'uqn',
    externalId: id,
    title,
    officialUrl,
    taxonomyId:
      category ??
      rss?.category ??
      (rss ? null : (previous?.taxonomyId ?? null)),
    entity,
    publication,
    publicationRaw: {
      rss: rss?.date ?? previous?.publicationRaw.rss ?? null,
      gregorian,
      hijri,
      published: published[0] ?? null,
      modified: raw(nodes[0]?.dateModified),
      widget: widget
        ? widget.publicationRaw
        : (previous?.publicationRaw.widget ?? null),
      widgetHijri: widget
        ? widget.hijriRaw
        : (previous?.publicationRaw.widgetHijri ?? null),
    },
    detailParserVersion,
    detailValidators: response.validators,
    detailTaxonomy: category ?? null,
    rssTaxonomy: rss ? rss.category : (previous?.rssTaxonomy ?? null),
    multipleClauses,
    effect,
  };
}

function makeEffect(
  publication: Day,
  portalDateRaw: string | null,
  clause: string | null,
  multiple: boolean,
): EffectEvidence {
  return multiple
    ? {
        state: 'unknown',
        date: null,
        clause,
        portalDateRaw,
        reason: 'ambiguous',
      }
    : corroborateEffect(publication, portalDateRaw, clause);
}

export async function readUqn(
  get: PortalGet,
  context: UqnReadContext,
): Promise<SnapshotResult> {
  const warnings = new Set<SourceWarning>();
  try {
    const rss = parseRss(await textOf(get, new URL('/rssFeed/21', origin)));
    const rssById = new Map(rss.map((row) => [row.id, row]));
    const prior = new Set(context.rssIds);
    const overlap = rss.findLastIndex(({ id }) => prior.has(id));
    const initial = rss.slice(0, 12);
    const unobserved = prior.size
      ? rss
          .slice(0, overlap === -1 ? rss.length : Math.max(12, overlap + 1))
          .filter(({ id }) => !prior.has(id))
      : initial;
    const listingLinks = new Map<string, string>();
    const candidates = new Map<string, RssRow | null>(
      unobserved.map((row) => [row.id, row]),
    );
    if (prior.size && overlap === -1)
      await reconcileListing(get, rss, prior, candidates, listingLinks);
    for (const row of rss) {
      const old = context.retained?.get(row.id);
      if (
        old &&
        (old.publicationRaw.rss !== row.date ||
          old.rssTaxonomy !== row.category)
      )
        candidates.set(row.id, row);
    }
    const widgets = await readWidgets(get);
    if (!widgets.size && (context.widgetCount ?? 0) > 0)
      throw new PortalFailure('empty');
    const horizon = initial.map((row) => row.publication).sort()[0];
    for (const [id, row] of widgets) {
      const old = context.retained?.get(id);
      if (
        old
          ? old.effect.portalDateRaw !== row.portalDate ||
            (row.publication && row.publication !== old.publication)
          : row.publication && horizon && row.publication >= horizon
      )
        candidates.set(id, rssById.get(id) ?? null);
    }
    const items: UqnObservation[] = [];
    for (const [id, row] of candidates)
      items.push(
        await detail(
          get,
          id,
          row,
          widgets.get(id),
          context.retained?.get(id),
          listingLinks.get(id),
        ),
      );
    let auditCursor = context.auditCursor;
    let staleRepairCursor = context.staleRepairCursor;
    const audit = context.auditIds?.slice(0, 2) ?? [];
    const stale = [...(context.retained?.values() ?? [])]
      .filter((item) => item.detailParserVersion !== detailParserVersion)
      .map(({ externalId }) => externalId)
      .sort();
    const staleStart = Math.max(
      0,
      stale.findIndex((id) => id > (staleRepairCursor ?? '')),
    );
    const staleBatch = new Set(
      [...stale.slice(staleStart), ...stale.slice(0, staleStart)].slice(0, 12),
    );
    for (const id of new Set([...audit, ...staleBatch])) {
      if (candidates.has(id)) {
        if (audit.includes(id)) auditCursor = id;
        if (staleBatch.has(id)) staleRepairCursor = id;
        continue;
      }
      let stop = false;
      try {
        items.push(
          await detail(
            get,
            id,
            rssById.get(id) ?? null,
            widgets.get(id),
            context.retained?.get(id),
          ),
        );
      } catch (error) {
        if (!(error instanceof PortalFailure)) throw error;
        if (error.code === 'request_limit') break;
        if (error.status !== 404 && error.status !== 410) {
          if (!stale.includes(id)) throw error;
          warnings.add('stale_detail_skipped');
          stop = error.retryAt !== undefined;
        }
      }
      if (audit.includes(id)) auditCursor = id;
      if (staleBatch.has(id)) staleRepairCursor = id;
      if (stop) break;
    }
    for (const item of items) {
      if (!item.taxonomyId) warnings.add('unknown_taxonomy');
      if (item.effect.state === 'unknown') warnings.add('unknown_effect');
    }
    return {
      complete: true,
      items,
      warnings: [...warnings],
      coverage: {
        rssIds: rss.map(({ id }) => id),
        widgetCount: widgets.size,
        ...(auditCursor ? { auditCursor } : {}),
        ...(staleRepairCursor ? { staleRepairCursor } : {}),
      },
    };
  } catch (error) {
    return incomplete(error, [...warnings]);
  }
}
