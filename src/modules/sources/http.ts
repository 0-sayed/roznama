import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { gazetteCategories } from './taxonomy';
import type {
  IncompleteSnapshot,
  PortalGet,
  SourceId,
  SourceIssue,
  SourceWarning,
} from './types';

export const portalRequestSpacingMs = 1000;

export interface PortalRequestPacing {
  wait(): Promise<void>;
  record(): Promise<void>;
}

export const portalOrigins = {
  uqn: 'https://www.uqn.gov.sa',
  istitlaa: 'https://istitlaa.scbc.gov.sa',
} as const;
const handler = '/_layouts/15/ncc.rayak/ncchandler.ashx';
export const uqnDetailPath =
  /^\/decisions-and-regulations\/(?:[a-z0-9-]+\/)?(\d+)$/i;
const categoryPaths = new Set(
  gazetteCategories.map(({ id }) => '/decisions/' + id),
);
const bodyLimit = 2 * 1024 * 1024;
const retryDelay = 2000;
const hour = 3_600_000;
const weekdays = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const httpDates = [
  /^(?<weekday>[A-Z][a-z]{2}), (?<day>[0-9]{2}) (?<month>[A-Z][a-z]{2}) (?<year>[0-9]{4}) (?<time>[0-9]{2}:[0-9]{2}:[0-9]{2}) GMT$/,
  /^(?<weekday>Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), (?<day>[0-9]{2})-(?<month>[A-Z][a-z]{2})-(?<year>[0-9]{2}) (?<time>[0-9]{2}:[0-9]{2}:[0-9]{2}) GMT$/,
  /^(?<weekday>[A-Z][a-z]{2}) (?<month>[A-Z][a-z]{2}) (?<day> [1-9]|[0-9]{2}) (?<time>[0-9]{2}:[0-9]{2}:[0-9]{2}) (?<year>[0-9]{4})$/,
];
const transientNetworkCodes = new Set([
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETRESET',
  'ENETUNREACH',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);
const recordSchema = z.record(z.string(), z.unknown());

export class PortalFailure extends Error {
  constructor(
    readonly code: SourceIssue,
    readonly retryAt?: Date,
    readonly status?: number,
  ) {
    super(code);
  }
}

export function portalRecord(value: unknown) {
  const result = recordSchema.safeParse(value);
  if (!result.success) throw new PortalFailure('malformed');
  return result.data;
}

export function incomplete(
  error: unknown,
  warnings: SourceWarning[] = [],
): IncompleteSnapshot {
  return error instanceof PortalFailure
    ? { complete: false, reason: error.code, warnings, retryAt: error.retryAt }
    : { complete: false, reason: 'malformed', warnings };
}

function allows(source: SourceId, url: URL) {
  if (
    url.origin !== portalOrigins[source] ||
    url.username ||
    url.password ||
    url.hash
  )
    return false;
  if (source === 'istitlaa') {
    const path = url.pathname.toLowerCase();
    const operation = url.searchParams.get('op');
    return (
      (path === handler && operation === 'searchProjectsByFiltersAdv') ||
      (path === '/ar' + handler && operation === 'getAllSectorsAndAgencies')
    );
  }
  const path = url.pathname.toLowerCase();
  return (
    ['/rssfeed/21', '/official-access', '/api/widget/77/json'].includes(path) ||
    uqnDetailPath.test(path) ||
    categoryPaths.has(path)
  );
}

function httpDate(value: string, now: number): number {
  const parts = httpDates.map((form) => form.exec(value)?.groups).find(Boolean);
  if (!parts) return NaN;
  const day = Number(parts.day);
  const month = months.indexOf(parts.month ?? '');
  const [hours = NaN, minutes = NaN, seconds = NaN] = (parts.time ?? '')
    .split(':')
    .map(Number);
  if (month < 0 || hours > 23 || minutes > 59 || seconds > 59) return NaN;
  let year = Number(parts.year);
  const date = new Date(0);
  date.setUTCHours(hours, minutes, seconds);
  if (parts.year?.length === 2) {
    // Interpret the obsolete two-digit year within the HTTP 50-year window.
    const pivot = new Date(now);
    pivot.setUTCFullYear(pivot.getUTCFullYear() + 50);
    year += Math.floor(pivot.getUTCFullYear() / 100) * 100;
    date.setUTCFullYear(year, month, day);
    if (date > pivot) year -= 100;
  }
  date.setUTCFullYear(year, month, day);
  if (
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day ||
    weekdays[date.getUTCDay()] !== parts.weekday?.slice(0, 3)
  )
    return NaN;
  return date.getTime();
}

function retryAfter(value: string | null, now: number): Date | undefined {
  if (!value) return undefined;
  const parsed = /^\d+$/.test(value)
    ? now + Number(value) * 1000
    : httpDate(value, now);
  const date = new Date(parsed);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

function isTransientNetworkError(error: unknown): boolean {
  if (error instanceof AggregateError)
    return (
      error.errors.length > 0 && error.errors.every(isTransientNetworkError)
    );
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    transientNetworkCodes.has(error.code)
  );
}

async function readBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > bodyLimit) throw new PortalFailure('body_limit');
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function createPortalGet(
  source: SourceId,
  options: {
    userAgent: string;
    limit?: number;
    fetch: typeof globalThis.fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    signal?: AbortSignal;
    pacing?: PortalRequestPacing;
  },
): PortalGet {
  const { userAgent, signal, fetch, pacing } = options;
  const clock = options.now ?? (() => performance.now());
  const pause = options.sleep ?? sleep;
  const limit = options.limit ?? (source === 'uqn' ? 32 : 30);
  let attempts = 0;
  let lastStarted = -Infinity;
  let queue: Promise<unknown> = Promise.resolve();
  let blocked: PortalFailure | undefined;

  return (url, validators) => {
    const run = queue.then(async () => {
      if (!allows(source, url)) throw new PortalFailure('invalid_url');
      if (blocked) throw blocked;
      const headers = new Headers({ 'user-agent': userAgent });
      if (validators?.etag) headers.set('if-none-match', validators.etag);
      if (validators?.lastModified)
        headers.set('if-modified-since', validators.lastModified);
      for (let attempt = 0; ; attempt += 1) {
        if (attempts >= limit) throw new PortalFailure('request_limit');
        const delay = portalRequestSpacingMs - (clock() - lastStarted);
        if (delay > 0) await pause(delay);
        await pacing?.wait();
        signal?.throwIfAborted();
        lastStarted = clock();
        attempts += 1;
        const timeout = AbortSignal.timeout(5000);
        try {
          const response = await fetch(url, {
            method: 'GET',
            headers,
            redirect: 'error',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          }).finally(() => pacing?.record());
          const fresh = {
            etag: response.headers.get('etag') ?? undefined,
            lastModified: response.headers.get('last-modified') ?? undefined,
          };
          if (response.status === 304)
            return { status: 304 as const, text: null, validators: fresh };
          if (response.status === 200)
            return {
              status: 200 as const,
              text: await readBody(response),
              validators: fresh,
            };
          await response.body?.cancel().catch(() => undefined);
          const status = response.status;
          const wallTime = Date.now();
          const retryAt =
            status === 429 || status === 503
              ? retryAfter(response.headers.get('retry-after'), wallTime)
              : undefined;
          if (status === 403 || status === 429) {
            blocked =
              status === 403
                ? new PortalFailure('forbidden', new Date(wallTime + 24 * hour))
                : new PortalFailure(
                    'rate_limited',
                    new Date(
                      Math.max(wallTime + 12 * hour, retryAt?.getTime() ?? 0),
                    ),
                  );
            throw blocked;
          }
          throw new PortalFailure(
            status >= 500 ? 'upstream_error' : 'http_error',
            retryAt,
            status,
          );
        } catch (error) {
          signal?.throwIfAborted();
          const issue =
            error instanceof PortalFailure
              ? error
              : timeout.aborted ||
                  (error instanceof DOMException &&
                    error.name === 'TimeoutError')
                ? new PortalFailure('timeout')
                : error instanceof TypeError &&
                    isTransientNetworkError(error.cause)
                  ? new PortalFailure('upstream_error')
                  : new PortalFailure('http_error');
          const canRetry =
            attempt === 0 &&
            attempts < limit &&
            (issue.code === 'timeout' || issue.code === 'upstream_error');
          const wait = (issue.retryAt?.getTime() ?? 0) - Date.now();
          if (canRetry && wait <= retryDelay) {
            await pause(retryDelay);
            continue;
          }
          if (issue.code === 'upstream_error' && wait > 0) blocked = issue;
          throw issue;
        }
      }
    });
    queue = run.catch(() => undefined);
    return run;
  };
}
