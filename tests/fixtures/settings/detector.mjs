import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const views = [
  ['settings', '/settings', 'إعدادات روزنامتك'],
  ['subscription', '/settings?sheet=subscription', 'أضفها لتقويم آيفون'],
  ['deletion', '/settings?sheet=delete', 'تحذف روزنامتك؟'],
];
const inertApple = 'webcal://example.test/fixture';
const inertCopy = 'https://example.test/fixture';

/** @param {{ origin: string, cookies: string, directory: string, viewport: string, only?: 'settings' }} options */
export async function detectSettings({
  origin,
  cookies,
  directory,
  viewport,
  only,
}) {
  const app = new URL(origin);
  if (app.hostname !== '127.0.0.1')
    throw new Error('Settings detector needs the loopback fixture app');
  const visited = new Set();
  let openedSubscription = false;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', app);
      const state = url.pathname + url.search;
      const view = views.find(([, path]) => path === state);
      const subscription =
        request.method === 'POST' && state === '/api/settings/feed';
      const asset =
        url.pathname.startsWith('/_next/static/') ||
        url.pathname.startsWith('/icons/');
      if (
        url.origin !== app.origin ||
        !(subscription || (request.method === 'GET' && (view || asset)))
      ) {
        response.writeHead(404).end();
        return;
      }
      const headers = new Headers({ cookie: cookies });
      if (subscription) {
        let input = '';
        for await (const chunk of request) {
          input += chunk.toString();
          if (input.length > 64)
            throw new Error('Fixture request is too large');
        }
        if (JSON.parse(input).action !== 'open') {
          response.writeHead(403).end();
          return;
        }
        headers.set('origin', app.origin);
        headers.set('content-type', 'application/json');
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: '{"action":"open"}',
          redirect: 'manual',
        });
        await upstream.body?.cancel();
        if (!upstream.ok) throw new Error('Fixture feed did not open');
        openedSubscription = true;
        response.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            appleUrl: inertApple,
            copyUrl: inertCopy,
          }),
        );
        return;
      }
      const upstream = await fetch(url, { headers, redirect: 'manual' });
      const type =
        upstream.headers.get('content-type') ?? 'application/octet-stream';
      if (!upstream.ok) throw new Error('Unexpected fixture response');
      if (view) {
        const html = (await upstream.text()).replace(
          /t005-[a-f0-9-]{36}@example\.test/g,
          '[masked]',
        );
        if (!html.includes(view[2]))
          throw new Error('Detector did not reach the expected view');
        visited.add(view[0]);
        response.writeHead(200, { 'content-type': type }).end(html);
      } else {
        response
          .writeHead(200, { 'content-type': type })
          .end(Buffer.from(await upstream.arrayBuffer()));
      }
    } catch {
      response.writeHead(502).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing detector bridge address');
  try {
    for (const [state, path] of views) {
      if (only && state !== only) continue;
      const url = 'http://127.0.0.1:' + address.port + path;
      await scan(directory, state, url, viewport);
      if (
        !visited.has(state) ||
        (state === 'subscription' && !openedSubscription)
      ) {
        throw new Error(
          'Detector did not render the authenticated ' + state + ' view',
        );
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

async function scan(directory, state, url, viewport) {
  const proxy = 'http://127.0.0.1:9';
  const command = join(
    process.env.HOME,
    '.codex/skills/impeccable/scripts/impeccable',
  );
  const { error, stdout, stderr } = await new Promise((done) => {
    execFile(
      command,
      ['detect', url, '--viewport', viewport, '--json'],
      {
        env: {
          ...process.env,
          HTTP_PROXY: proxy,
          HTTPS_PROXY: proxy,
          ALL_PROXY: proxy,
          http_proxy: proxy,
          https_proxy: proxy,
          all_proxy: proxy,
          NO_PROXY: '127.0.0.1,localhost',
          no_proxy: '127.0.0.1,localhost',
          IMPECCABLE_DOWNLOAD_BASE: proxy,
          IMPECCABLE_HOME: join(directory, 'impeccable'),
          XDG_CACHE_HOME: join(directory, 'detector-cache'),
          XDG_CONFIG_HOME: join(directory, 'detector-config'),
        },
        timeout: 30_000,
      },
      (error, stdout, stderr) => done({ error, stdout, stderr }),
    );
  });
  const failure =
    /engine unavailable|browser unavailable|could not (?:launch|find).*browser/i.test(
      stdout + stderr,
    );
  const output = join(
    directory,
    'detector-' + state + '-' + viewport + '.json',
  );
  if (!stdout.trim() || failure) {
    await writeFile(
      output,
      JSON.stringify({
        status: 'failed',
        exitCode: error?.code ?? null,
        signal: error?.signal ?? null,
        emptyOutput: !stdout.trim(),
        engineUnavailable: failure,
      }) + '\n',
    );
    throw new Error('Impeccable scan failed for ' + state);
  }
  const report = stdout
    .replaceAll(inertApple, '[masked]')
    .replaceAll(inertCopy, '[masked]');
  JSON.parse(report);
  await writeFile(output, report);
  if (error) throw new Error('Impeccable reported violations for ' + state);
}
