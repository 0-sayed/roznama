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
