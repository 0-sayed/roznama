import { describe, expect, it, vi } from 'vitest';
import { createPortalGet } from '../../../src/modules/sources/http';

const rss = new URL('https://www.uqn.gov.sa/rssFeed/21');
function transport(fetch: typeof globalThis.fetch, limit = 10) {
  let time = 0;
  const sleep = vi.fn((ms: number) => {
    time += ms;
    return Promise.resolve();
  });
  const get = createPortalGet('uqn', {
    fetch,
    limit,
    userAgent: 'Roznama test (fixture@example.test)',
    now: () => time,
    sleep,
  });
  return { get, sleep };
}

describe('portal transport', () => {
  it('serializes requests, identifies itself, and uses conditional headers', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response('one', { headers: { etag: '"a"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const { get, sleep } = transport(fetch);
    const [first, second] = await Promise.all([
      get(rss),
      get(rss, { etag: '"a"' }),
    ]);
    expect(first).toMatchObject({ text: 'one', validators: { etag: '"a"' } });
    expect(second).toMatchObject({ status: 304, text: null });
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({
      method: 'GET',
      redirect: 'error',
    });
    const headers = new Headers(fetch.mock.calls[1]?.[1]?.headers);
    expect(headers.get('user-agent')).toBe(
      'Roznama test (fixture@example.test)',
    );
    expect(headers.get('if-none-match')).toBe('"a"');
  });

  it.each([403, 429])('stops on a %s block', async (status) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response('', {
        status,
        headers: { 'retry-after': '86400' },
      }),
    );
    const { get } = transport(fetch);
    await expect(get(rss)).rejects.toMatchObject({
      code: status === 403 ? 'forbidden' : 'rate_limited',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries one timeout and denies unrelated URLs and redirects', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'))
      .mockResolvedValueOnce(new Response('ok'))
      .mockResolvedValueOnce(new Response('', { status: 302 }));
    const { get, sleep } = transport(fetch);
    await expect(
      get(new URL('https://example.test/rssFeed/21')),
    ).rejects.toMatchObject({ code: 'invalid_url' });
    await expect(get(new URL('/robots.txt', rss))).rejects.toMatchObject({
      code: 'invalid_url',
    });
    await expect(get(rss)).resolves.toMatchObject({ text: 'ok' });
    expect(sleep).toHaveBeenCalledWith(2000);
    await expect(get(rss)).rejects.toMatchObject({ code: 'http_error' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('bounds actual body bytes and request counts', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response('x'.repeat(2 * 1024 * 1024 + 1)));
    const { get } = transport(fetch, 1);
    await expect(get(rss)).rejects.toMatchObject({ code: 'body_limit' });
    await expect(get(rss)).rejects.toMatchObject({ code: 'request_limit' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it.each(['ECONNRESET', 'EAI_AGAIN', 'UND_ERR_SOCKET'])(
  'retries a transient fetch failure caused by %s',
  async (code) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code } }))
      .mockResolvedValueOnce(new Response('ok'));
    const { get, sleep } = transport(fetch);
    await expect(get(rss)).resolves.toMatchObject({ text: 'ok' });
    expect(sleep).toHaveBeenCalledExactlyOnceWith(2000);
  },
);

it('does not retry a redirect rejection or invalid UTF-8', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(
      new TypeError('fetch failed', {
        cause: new Error('unexpected redirect'),
      }),
    )
    .mockResolvedValueOnce(new Response(Uint8Array.of(255)));
  const { get, sleep } = transport(fetch);
  await expect(get(rss)).rejects.toMatchObject({ code: 'http_error' });
  await expect(get(rss)).rejects.toMatchObject({ code: 'http_error' });
  expect(sleep).not.toHaveBeenCalledWith(2000);
  expect(fetch).toHaveBeenCalledTimes(2);
});

const wallTime = new Date('2026-12-01T12:00:00Z');

it.each([
  ['Wed, 02 Dec 2026 07:00:00 GMT', '2026-12-02T07:00:00Z'],
  ['Wednesday, 02-Dec-26 07:00:00 GMT', '2026-12-02T07:00:00Z'],
  ['Wed Dec  2 07:00:00 2026', '2026-12-02T07:00:00Z'],
  ['Tue, 30 Feb 2027 07:00:00 GMT', '2026-12-02T00:00:00Z'],
  ['Wed, 02 Dec 2026 24:00:00 GMT', '2026-12-02T00:00:00Z'],
  ['2026-12-02T07:00:00Z', '2026-12-02T00:00:00Z'],
  ['1', '2026-12-02T00:00:00Z'],
])(
  'parses Retry-After %s as an HTTP deadline with a 12-hour floor for 429',
  async (header, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(wallTime);
    try {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
        new Response(null, {
          status: 429,
          headers: { 'retry-after': header },
        }),
      );
      const { get } = transport(fetch);
      await expect(get(rss)).rejects.toMatchObject({
        code: 'rate_limited',
        retryAt: new Date(expected),
      });
    } finally {
      vi.useRealTimers();
    }
  },
);

it('defers a source on 503 when Retry-After exceeds the in-run retry delay', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(wallTime);
  try {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        new Response(null, { status: 503, headers: { 'retry-after': '120' } }),
      );
    const { get, sleep } = transport(fetch);
    for (let request = 0; request < 2; request += 1) {
      await expect(get(rss)).rejects.toMatchObject({
        code: 'upstream_error',
        retryAt: new Date('2026-12-01T12:02:00Z'),
      });
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it.each(['1', 'invalid'])(
  'retries 503 once with the bounded delay for Retry-After %s',
  async (header) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 503, headers: { 'retry-after': header } }),
      )
      .mockResolvedValueOnce(new Response('ok'));
    const { get, sleep } = transport(fetch);
    await expect(get(rss)).resolves.toMatchObject({ text: 'ok' });
    expect(sleep).toHaveBeenCalledExactlyOnceWith(2000);
  },
);

it('preserves the upstream failure when the last request uses the budget', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(null, { status: 502 }));
  const { get, sleep } = transport(fetch, 1);
  await expect(get(rss)).rejects.toMatchObject({ code: 'upstream_error' });
  expect(sleep).not.toHaveBeenCalled();
  await expect(get(rss)).rejects.toMatchObject({ code: 'request_limit' });
});
