import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

export async function detectNotifications({
  origin,
  cookies,
  directory,
  installation,
  accept,
}) {
  const app = new URL(origin);
  if (app.hostname !== '127.0.0.1')
    throw new Error('Detector needs the loopback fixture app');
  let proxyOrigin;
  let seenSetup = false;
  let seenForeground = false;
  let acceptance;

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, app);
      const complete =
        request.method === 'POST' &&
        url.pathname === '/api/onboarding/complete';
      if (
        url.origin !== app.origin ||
        (request.method !== 'GET' && !complete)
      ) {
        response.writeHead(403).end();
        return;
      }

      const foreground = url.pathname === '/api/notifications/foreground';
      if (foreground) await (acceptance ??= accept());
      const headers = { cookie: cookies };
      const options = { headers, redirect: 'manual' };
      if (complete) {
        const chunks = [];
        let length = 0;
        for await (const chunk of request) {
          length += chunk.length;
          if (length > 4096) throw new Error('Oversized fixture request');
          chunks.push(chunk);
        }
        options.method = 'POST';
        options.body = Buffer.concat(chunks);
        headers.origin = app.origin;
        headers['content-type'] = 'application/json';
      }
      const upstream = await fetch(url, options);
      if (complete && upstream.ok) seenSetup = true;
      const type =
        upstream.headers.get('content-type') ?? 'application/octet-stream';
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = new URL(upstream.headers.get('location') ?? '/', app);
        if (location.origin !== app.origin)
          throw new Error('Unexpected fixture redirect');
        response
          .writeHead(upstream.status, {
            location: location.pathname + location.search,
          })
          .end();
      } else if (foreground && upstream.ok) {
        const body = (await upstream.text()).replaceAll(
          app.origin,
          proxyOrigin,
        );
        seenForeground ||= body.includes(proxyOrigin + '/calendar/events/');
        response.writeHead(upstream.status, { 'content-type': type }).end(body);
      } else if (type.includes('text/html') && url.pathname === '/calendar') {
        const boot = `<script>localStorage.setItem('roznama:push-installation',${JSON.stringify(installation)});</script>`;
        const html = (await upstream.text()).replace(
          '</head>',
          boot + '</head>',
        );
        response.writeHead(upstream.status, { 'content-type': type }).end(html);
      } else {
        const body = Buffer.from(await upstream.arrayBuffer());
        response.writeHead(upstream.status, { 'content-type': type }).end(body);
      }
    } catch {
      response.writeHead(502).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  proxyOrigin = `http://127.0.0.1:${server.address().port}`;
  try {
    await scan(
      directory,
      'setup',
      proxyOrigin + '/onboarding/complete',
      '390x844',
    );
    if (!seenSetup)
      throw new Error('The detector did not load notification setup');
    await scan(directory, 'foreground', proxyOrigin + '/calendar', '1440x900');
    if (!seenForeground)
      throw new Error(
        'The detector did not render a fixture foreground delivery',
      );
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
  const { error, report } = await new Promise((done) => {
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
        },
        timeout: 30_000,
      },
      (error, stdout, stderr) => done({ error, report: stdout + stderr }),
    );
  });
  await writeFile(join(directory, 'detector-' + state + '.log'), report);
  if (
    error ||
    !report.trim() ||
    /engine unavailable|browser unavailable|could not (?:launch|find).*browser/i.test(
      report,
    )
  ) {
    throw new Error('Impeccable scan failed for ' + state);
  }
}
