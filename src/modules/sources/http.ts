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

export const portalOrigins = {
  uqn: 'https://www.uqn.gov.sa',
  istitlaa: 'https://istitlaa.scbc.gov.sa',
} as const;
const handler = '/_layouts/15/ncc.rayak/ncchandler.ashx';
const categoryPaths = new Set(
  gazetteCategories.map(({ id }) => '/decisions/' + id),
);
const bodyLimit = 2 * 1024 * 1024;
const recordSchema = z.record(z.string(), z.unknown());

export class PortalFailure extends Error {
  constructor(
    readonly code: SourceIssue,
    readonly retryAt?: Date,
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
    /^\/decisions-and-regulations\/\d+$/.test(path) ||
    categoryPaths.has(path)
  );
}

function retryDate(value: string | null, now: number): Date {
  const minimum = now + 12 * 60 * 60 * 1000;
  const parsed =
    value && /^\d+$/.test(value)
      ? now + Number(value) * 1000
      : Date.parse(value ?? '');
  const time = Number.isFinite(new Date(parsed).getTime()) ? parsed : minimum;
  return new Date(Math.max(time, minimum));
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
    fetch?: typeof globalThis.fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    signal?: AbortSignal;
  },
): PortalGet {
  const { userAgent, signal } = options;
  const fetch = options.fetch ?? globalThis.fetch;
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
        const delay = 1000 - (clock() - lastStarted);
        if (delay > 0) await pause(delay);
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
          });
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
          if (response.status === 403 || response.status === 429) {
            blocked =
              response.status === 403
                ? new PortalFailure(
                    'forbidden',
                    new Date(Date.now() + 86_400_000),
                  )
                : new PortalFailure(
                    'rate_limited',
                    retryDate(response.headers.get('retry-after'), Date.now()),
                  );
            throw blocked;
          }
          throw new PortalFailure(
            response.status >= 500 ? 'upstream_error' : 'http_error',
          );
        } catch (error) {
          const issue =
            error instanceof PortalFailure
              ? error
              : timeout.aborted ||
                  (error instanceof DOMException &&
                    error.name === 'TimeoutError')
                ? new PortalFailure('timeout')
                : new PortalFailure('http_error');
          if (
            attempt ||
            (issue.code !== 'timeout' && issue.code !== 'upstream_error')
          )
            throw issue;
          await pause(2000);
        }
      }
    });
    queue = run.catch(() => undefined);
    return run;
  };
}
