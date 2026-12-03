import { addDays, fromUmmAlQura, parseGregorian, riyadhDay } from './dates';
import {
  incomplete,
  PortalFailure,
  portalOrigins,
  portalRecord as record,
} from './http';
import { consultationSectors } from './taxonomy';
import type {
  ConsultationObservation,
  Day,
  PortalGet,
  SnapshotResult,
  SourceWarning,
} from './types';

const origin = portalOrigins.istitlaa;
const handler = '/_layouts/15/NCC.Rayak/NCCHandler.ashx';
const pageSize = 5;
const knownSectors = new Set<number>(consultationSectors.map(({ id }) => id));

function integer(value: unknown) {
  if (
    typeof value !== 'number' &&
    !(typeof value === 'string' && /^\d+$/.test(value))
  ) {
    throw new PortalFailure('malformed');
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0)
    throw new PortalFailure('malformed');
  return number;
}

function optionalText(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new PortalFailure('malformed');
  return value.trim() ? value : null;
}

function text(value: unknown) {
  const raw = optionalText(value);
  if (raw === null) throw new PortalFailure('malformed');
  return raw;
}

function bool(value: unknown) {
  if (typeof value === 'boolean') return value;
  if (value === 0 || value === '0' || value === 'False') return false;
  if (value === 1 || value === '1' || value === 'True') return true;
  throw new PortalFailure('malformed');
}

async function json(get: PortalGet, url: URL): Promise<unknown> {
  const result = await get(url);
  if (result.status !== 200) throw new PortalFailure('partial');
  return JSON.parse(result.text) as unknown;
}

async function getProjects(
  get: PortalGet,
  lang: 'ar' | 'en',
  closed: boolean,
  onPage?: (ids: string[]) => void,
) {
  const rows = new Map<string, Record<string, unknown>>();
  const maxPages = closed ? 2 : 10;
  let total: number | undefined;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = new URL(handler, origin);
    url.search = new URLSearchParams({
      op: 'searchProjectsByFiltersAdv',
      pageNum: String(page),
      pageSize: String(pageSize),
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
    }).toString();
    const payload = record(await json(get, url));
    const count = integer(payload.TotalSearchResults);
    if (total !== undefined && count !== total)
      throw new PortalFailure('partial');
    total = count;
    if (
      (!closed && total > maxPages * pageSize) ||
      !Array.isArray(payload.projects) ||
      payload.projects.length !== Math.min(pageSize, total - rows.size)
    )
      throw new PortalFailure('partial');
    const pageIds = [];
    for (const value of payload.projects as unknown[]) {
      const entry = record(value);
      const id = text(entry.IdUnique);
      if (id !== id.trim() || id.length > 200 || rows.has(id))
        throw new PortalFailure('partial');
      rows.set(id, entry);
      pageIds.push(id);
    }
    onPage?.(pageIds);
    if (rows.size === total) break;
  }
  return rows;
}

async function getTaxonomy(get: PortalGet) {
  const lookup = new URL('/ar/_LAYOUTS/15/NCC.Rayak/NCCHandler.ashx', origin);
  lookup.searchParams.set('op', 'getAllSectorsAndAgencies');
  const payload = await json(get, lookup);
  if (!Array.isArray(payload) || !payload.length)
    throw new PortalFailure('malformed');
  const sectors = new Map<number, Map<number, string>>();
  for (const value of payload as unknown[]) {
    const sector = record(value);
    const sectorId = integer(sector.Id);
    if (sectors.has(sectorId) || !Array.isArray(sector.Agencies))
      throw new PortalFailure('malformed');
    const agencies = new Map<number, string>();
    for (const entry of sector.Agencies as unknown[]) {
      const agency = record(entry);
      const id = integer(agency.Id);
      if (agencies.has(id)) throw new PortalFailure('malformed');
      agencies.set(id, text(agency.Title));
    }
    sectors.set(sectorId, agencies);
  }
  return sectors;
}

function joinedDay(ar: string, en: string | null) {
  const converted = fromUmmAlQura(ar);
  if (!converted || (en !== null && parseGregorian(en, 'dmy') !== converted))
    throw new PortalFailure('invalid_date');
  return converted;
}

function observation(
  id: string,
  ar: Record<string, unknown>,
  en: Record<string, unknown> | undefined,
  closed: boolean,
  taxonomy: Awaited<ReturnType<typeof getTaxonomy>>,
): ConsultationObservation {
  const startAr = text(ar.StartDate);
  const endAr = text(ar.EndDate);
  const startEn = optionalText(en?.StartDate);
  const endEn = optionalText(en?.EndDate);
  const opening = joinedDay(startAr, startEn);
  const closing = joinedDay(endAr, endEn);
  if (opening > closing) throw new PortalFailure('invalid_date');
  const sectorId = integer(ar.SectorId);
  const agencyId = integer(ar.AgencyId);
  const agencies = taxonomy.get(sectorId);
  const entity =
    ar.Agency == null
      ? (agencies?.get(agencyId) ?? null)
      : (optionalText(record(ar.Agency).Title) ??
        agencies?.get(agencyId) ??
        null);
  const official = new URL(text(ar.URL), origin);
  if (
    official.origin !== origin ||
    official.username ||
    official.password ||
    !/^\/ar\//i.test(official.pathname)
  ) {
    throw new PortalFailure('invalid_url');
  }
  const portalStatus = text(ar.Status);
  if (!closed && /^closed$/i.test(portalStatus.trim()))
    throw new PortalFailure('partial');
  return {
    source: 'istitlaa',
    externalId: id,
    title: text(ar.Title).trim(),
    officialUrl: official.href,
    taxonomyId:
      knownSectors.has(sectorId) && agencies ? String(sectorId) : null,
    entity,
    opening,
    closing,
    state: closed ? 'closed' : 'active',
    portalStatus,
    hasResults: bool(ar.HasResults),
    allowComment: bool(ar.AllowComment),
    datesRaw: {
      startAr,
      endAr,
      startEn,
      endEn,
      modified: optionalText(ar.Modified),
    },
  };
}

export async function readIstitlaa(
  get: PortalGet,
  {
    today,
    trackedActive,
    now = () => new Date(),
  }: { today: Day; trackedActive?: ReadonlySet<string>; now?: () => Date },
): Promise<SnapshotResult> {
  const warnings = new Set<SourceWarning>();
  try {
    const activeAr = await getProjects(get, 'ar', false);
    if (!activeAr.size) throw new PortalFailure('empty');
    const activeEn = await getProjects(get, 'en', false);
    if ([...activeEn.keys()].some((id) => !activeAr.has(id)))
      throw new PortalFailure('partial');
    const closedObservedDays = new Map<string, Day>();
    const closedAr = await getProjects(get, 'ar', true, (ids) => {
      const day = riyadhDay(now());
      for (const id of ids) closedObservedDays.set(id, day);
    });
    const closedEn = await getProjects(get, 'en', true);
    if ([...closedAr.keys(), ...closedEn.keys()].some((id) => activeAr.has(id)))
      throw new PortalFailure('partial');
    const taxonomy = await getTaxonomy(get);
    const cutoff = addDays(today, -30);
    const items = [
      ...[...activeAr].map(([id, ar]) =>
        observation(id, ar, activeEn.get(id), false, taxonomy),
      ),
      ...[...closedAr]
        .filter(([id, ar]) => {
          const closing = joinedDay(text(ar.EndDate), null);
          return closing >= cutoff || trackedActive?.has(id);
        })
        .map(([id, ar]) =>
          observation(id, ar, closedEn.get(id), true, taxonomy),
        ),
    ];
    if (items.some((item) => item.taxonomyId === null))
      warnings.add('unknown_taxonomy');
    return {
      complete: true,
      items,
      coverage: {},
      warnings: [...warnings],
      closedObservedDays,
    };
  } catch (error) {
    if (error instanceof PortalFailure && error.code === 'invalid_date')
      warnings.add('invalid_date');
    return incomplete(error, [...warnings]);
  }
}
