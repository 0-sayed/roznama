import { execFile, spawn } from 'node:child_process';
import { createECDH, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety.ts';
import { readShellEnv } from '../../../src/server/env/schema.ts';
import {
  createGoogleFixture,
  googleFixtureClientId,
  googleTokenEndpoint,
} from './fake-google.mjs';
import { startSmtpFixture } from './smtp-fixture.mjs';
import { seedAdminState } from '../admin/seed.mjs';

const providers = [
  'BETTER_AUTH_SECRET',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
];
if (providers.some((name) => process.env[name]?.trim())) {
  throw new Error(
    'Clear inherited provider configuration before starting the browser fixtures',
  );
}

const testUrl = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
const appOrigin = new URL(readShellEnv(process.env).appOrigin);
if (appOrigin.hostname !== '127.0.0.1' || !appOrigin.port) {
  throw new Error('Browser fixture requires a canonical loopback origin');
}

const pool = new Pool({ connectionString: testUrl });
try {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock(71001)');
    try {
      await migrate(drizzle(client), { migrationsFolder: 'drizzle' });
    } finally {
      await client.query('select pg_advisory_unlock(71001)');
    }
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}

const root = process.env.T001_EVIDENCE_DIR ?? '/tmp/roznama-t001-evidence';
await mkdir(root, { recursive: true });
const runtime = await mkdtemp(join(root, 'auth-fixture-'));
const manifest = join(root, 'fixtures-' + appOrigin.port + '.json');
const backupStatus = join(runtime, 'backup-status.json');
const certificate = join(runtime, 'certificate.pem');
const privateKey = join(runtime, 'key.pem');
const key = randomUUID();
const t005Evidence =
  process.env.ROZNAMA_T005_EVIDENCE === '/tmp/roznama-t005-evidence';
const appLogPath = join(runtime, 'app.log');
const google = createGoogleFixture();
const googleEnabled = process.env.ROZNAMA_TEST_GOOGLE_DISABLED !== '1';
let smtp;
let control;
let manifestCreated = false;

try {
  await promisify(execFile)('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-keyout',
    privateKey,
    '-out',
    certificate,
  ]);
  smtp = await startSmtpFixture({
    key: await readFile(privateKey),
    cert: await readFile(certificate),
  });
  control = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.method !== 'POST' || request.headers['x-fixture-key'] !== key) {
      response.writeHead(403).end('{}');
      return;
    }
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 8192) throw new Error('Fixture input is too large');
        chunks.push(chunk);
      }
      const input = Buffer.concat(chunks).toString('utf8');
      if (request.url === '/google/token') {
        const token = await google.fetch(googleTokenEndpoint, {
          method: 'POST',
          body: input,
        });
        response.writeHead(token.status).end(await token.text());
      } else if (request.url === '/google/authorize') {
        const { url, profile } = JSON.parse(input);
        if (!profile.email?.endsWith('@example.test'))
          throw new Error('Synthetic profile required');
        const target = google.authorize(url, profile);
        if (
          target.origin !== appOrigin.origin ||
          target.pathname !== '/api/auth/callback/google'
        ) {
          throw new Error('Unexpected fixture callback');
        }
        response.end(JSON.stringify({ callback: target.href }));
      } else if (request.url === '/t005/feed-log' && t005Evidence) {
        const { paths } = JSON.parse(input);
        if (
          !Array.isArray(paths) ||
          paths.length !== 3 ||
          paths.some(
            (path) =>
              typeof path !== 'string' ||
              !path.startsWith('/cal/') ||
              !path.endsWith('.ics'),
          )
        ) {
          throw new Error('Invalid log canary paths');
        }
        const needles = paths.flatMap((path) => [path, path.slice(5, -4)]);
        // Direct child output to a file so this read does not race pipe callbacks.
        const output =
          (await stat(appLogPath)).size <= 1_000_000
            ? await readFile(appLogPath, 'utf8')
            : null;
        const clean =
          output !== null &&
          needles.every((needle) => !output.includes(needle));
        await writeFile(
          '/tmp/roznama-t005-evidence/standalone-access.log',
          clean
            ? 'Standalone log canary passed.\n'
            : 'Standalone log canary failed.\n',
        );
        response.writeHead(clean ? 200 : 500).end(JSON.stringify({ clean }));
      } else if (request.url === '/admin/state') {
        const { state } = JSON.parse(input);
        await seedAdminState(testUrl, backupStatus, state);
        response
          .writeHead(200, { 'content-type': 'application/json' })
          .end('{}');
      } else if (request.url === '/smtp/code') {
        const { email } = JSON.parse(input);
        const otp = smtp.take(email);
        response.writeHead(otp ? 200 : 404).end(JSON.stringify({ otp }));
      } else {
        response.writeHead(404).end('{}');
      }
    } catch {
      response.writeHead(400).end('{}');
    }
  });
  control.listen(0, '127.0.0.1');
  await once(control, 'listening');
  const { port } = control.address();
  await writeFile(manifest, JSON.stringify({ port, key }), {
    mode: 0o600,
    flag: 'wx',
  });
  manifestCreated = true;

  const vapid = createECDH('prime256v1');
  const vapidPublicKey = vapid.generateKeys().toString('base64url');
  const vapidPrivateKey = Buffer.alloc(32);
  const scalar = vapid.getPrivateKey();
  scalar.copy(vapidPrivateKey, vapidPrivateKey.length - scalar.length);

  const appLog = t005Evidence ? await open(appLogPath, 'wx', 0o600) : null;
  const child = spawn(
    process.execPath,
    [
      ...(process.env.T011_CAPTURE === '1'
        ? ['--import', resolve('tests/fixtures/reminders/freeze-clock.mjs')]
        : []),
      '--import',
      resolve('tests/fixtures/onboarding/google-fetch-preload.mjs'),
      '.next/standalone/server.js',
    ],
    {
      env: {
        ...process.env,
        ADMIN_EMAIL_ALLOWLIST: [
          'admin-queue-chromium-desktop@example.test',
          'admin-queue-iphone-webkit@example.test',
          'admin-state-chromium-desktop@example.test',
          'admin-state-iphone-webkit@example.test',
        ].join(','),
        BACKUP_STATUS_PATH: backupStatus,
        HOSTNAME: '127.0.0.1',
        PORT: appOrigin.port,
        DATABASE_URL: testUrl,
        BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
        CALENDAR_FEED_SECRET: 'roznama-e2e-fixture-calendar-feed-key',
        VAPID_SUBJECT: 'mailto:fixture@example.test',
        VAPID_PUBLIC_KEY: vapidPublicKey,
        VAPID_PRIVATE_KEY: vapidPrivateKey.toString('base64url'),
        GOOGLE_CLIENT_ID: googleEnabled ? googleFixtureClientId : '',
        GOOGLE_CLIENT_SECRET: googleEnabled ? 'fixture-google-secret' : '',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_USER: 'fixture',
        SMTP_PASSWORD: 'fixture-password',
        SMTP_FROM: 'fixture@example.test',
        NODE_EXTRA_CA_CERTS: certificate,
        ROZNAMA_FIXTURE_ORIGIN: 'http://127.0.0.1:' + port,
        ROZNAMA_FIXTURE_KEY: key,
      },
      stdio: appLog ? ['ignore', appLog.fd, appLog.fd] : 'inherit',
    },
  );
  const stop = () => child.kill('SIGTERM');
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const exit = once(child, 'exit');
  await appLog?.close();
  const [status] = await exit;
  process.exitCode = status ?? 0;
} finally {
  if (control) await new Promise((finish) => control.close(finish));
  if (smtp) await smtp.close();
  if (manifestCreated) await rm(manifest);
  await rm(runtime, { recursive: true, force: true });
}
