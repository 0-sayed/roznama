import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:fs';
import { access, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { delimiter, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export async function resolveImpeccable(home, override, path = '') {
  if (override) return override;
  const candidates = path
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => resolve(directory, 'impeccable'));
  if (home)
    candidates.push(join(home, '.codex/skills/impeccable/scripts/impeccable'));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Try the next local installation.
    }
  }
  return 'impeccable';
}

export async function detectAdmin({
  origin,
  cookies,
  directory,
  executablePath,
  state,
}) {
  const app = new URL(origin);
  if (app.protocol !== 'http:' || app.hostname !== '127.0.0.1') {
    throw new Error('Admin detector requires the local fixture origin');
  }
  const cookie = cookies
    .map(({ name, value }) => name + '=' + value)
    .join('; ');
  let dashboard = false;
  let upstreamStatus = null;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, app);
      if (
        request.method !== 'GET' ||
        url.origin !== app.origin ||
        (url.pathname !== '/admin' &&
          !url.pathname.startsWith('/_next/static/'))
      ) {
        response.writeHead(404).end();
        return;
      }
      const upstream = await fetch(url, {
        headers: { cookie },
        redirect: 'manual',
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      if (url.pathname === '/admin') {
        upstreamStatus = upstream.status;
        dashboard = upstream.ok && body.includes('إدارة روزنامة');
      }
      response
        .writeHead(upstream.status, {
          'content-type':
            upstream.headers.get('content-type') ?? 'application/octet-stream',
          'cache-control': 'no-store',
        })
        .end(body);
    } catch {
      response.writeHead(502).end();
    }
  });
  server.on('connect', (_, socket) => socket.destroy());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const proxy = 'http://127.0.0.1:' + address.port;
  try {
    const { stdout, stderr } = await execute(
      await resolveImpeccable(
        process.env.HOME,
        process.env.IMPECCABLE_BIN,
        process.env.PATH,
      ),
      ['detect', '--json', proxy + '/admin'],
      {
        timeout: 25_000,
        env: {
          ...process.env,
          CI: '1',
          HTTP_PROXY: proxy,
          HTTPS_PROXY: proxy,
          ALL_PROXY: proxy,
          http_proxy: proxy,
          https_proxy: proxy,
          all_proxy: proxy,
          NO_PROXY: '127.0.0.1,localhost',
          no_proxy: '127.0.0.1,localhost',
          PUPPETEER_EXECUTABLE_PATH: executablePath,
          IMPECCABLE_HOME: join(directory, 'impeccable'),
          IMPECCABLE_DOWNLOAD_BASE: proxy,
          XDG_CONFIG_HOME: directory,
          XDG_CACHE_HOME: directory,
        },
      },
    ).catch((error) => {
      if (error.code === 2 && error.stdout) return error;
      throw error;
    });
    if (
      !dashboard ||
      /engine unavailable|browser unavailable|could not (?:launch|find)/i.test(
        stdout + stderr,
      )
    ) {
      await writeFile(
        join(directory, '03-detector-error.log'),
        stdout + stderr,
      );
      throw new Error(
        'Impeccable did not scan the authenticated admin page (upstream ' +
          upstreamStatus +
          ')',
      );
    }
    const report = JSON.parse(stdout);
    await writeFile(
      join(directory, 'admin-detector-' + state + '.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
    if (!Array.isArray(report) || report.length > 0) {
      throw new Error(
        'Impeccable reported findings for the ' + state + ' admin state',
      );
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
