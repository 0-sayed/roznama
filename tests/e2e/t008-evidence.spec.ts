import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, devices, expect, test, type Page } from '@playwright/test';
import { landingCopy } from '../../src/modules/landing/copy';
import { blockExternalBrowserRequests } from './calendar-fixtures';

const evidence = '/tmp/roznama-t008-evidence';
const execute = promisify(execFile);

function freeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else if (address && typeof address === 'object') resolve(address.port);
        else reject(new Error('Could not allocate a loopback port'));
      });
    });
  });
}

async function detect(page: Page, port: number, name: string) {
  const launcher = join(
    homedir(),
    '.codex/skills/impeccable/scripts/impeccable',
  );
  let status = 0;
  const { stdout, stderr } = await execute(
    launcher,
    ['detect', '--cdp', String(port), '--target', page.url(), '--json'],
    {
      cwd: evidence,
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        NODE_ENV: 'test',
        HOME: homedir(),
        PATH: process.env.PATH,
        IMPECCABLE_BIN: process.env.IMPECCABLE_BIN,
        IMPECCABLE_DOWNLOAD_BASE: 'http://127.0.0.1:9',
      },
    },
  ).catch((error: unknown) => {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      typeof error.code !== 'number' ||
      !('stdout' in error) ||
      typeof error.stdout !== 'string' ||
      !('stderr' in error) ||
      typeof error.stderr !== 'string'
    )
      throw error;
    status = error.code;
    return { stdout: error.stdout, stderr: error.stderr };
  });

  const report = join(evidence, 'detector', name);
  await writeFile(report + '.json', stdout);
  await writeFile(report + '.stderr', stderr);
  await writeFile(report + '.exit', String(status) + '\n');
  expect([0, 2]).toContain(status);
  expect(stdout + stderr).not.toMatch(
    /engine unavailable|browser unavailable/i,
  );
  const findings: unknown = JSON.parse(stdout);
  expect(Array.isArray(findings)).toBe(true);
}

test.use({ trace: 'off' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(
    'T008 landing evidence ' + colorScheme,
    async ({ browser, browserName, baseURL }, info) => {
      test.skip(
        process.env.T008_EVIDENCE_DIR !== evidence,
        'Enable local T008 evidence capture',
      );
      test.setTimeout(60_000);
      if (!baseURL) throw new Error('Missing fixture origin');
      const target = new URL('/', baseURL);
      expect(target.hostname).toBe('127.0.0.1');
      await mkdir(join(evidence, 'screens'), { recursive: true });
      await mkdir(join(evidence, 'detector'), { recursive: true });

      const desktop = browserName === 'chromium';
      const port = desktop ? await freeLoopbackPort() : null;
      const auditBrowser =
        port === null
          ? browser
          : await chromium.launch({
              headless: true,
              args: [
                '--remote-debugging-port=' + String(port),
                '--remote-debugging-address=127.0.0.1',
                '--disable-background-networking',
                '--disable-component-update',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
              ],
            });
      try {
        const context = await auditBrowser.newContext({
          ...(desktop ? devices['Desktop Chrome'] : devices['iPhone 15']),
          viewport: desktop
            ? { width: 1440, height: 900 }
            : { width: 390, height: 844 },
          baseURL,
          colorScheme: colorScheme === 'light' ? 'dark' : 'light',
          locale: 'ar-SA',
          timezoneId: 'Asia/Riyadh',
          serviceWorkers: 'block',
        });
        try {
          await blockExternalBrowserRequests(context, target.origin);
          await context.addCookies([
            { name: 'roznama-theme', value: colorScheme, url: target.href },
          ]);
          const page = await context.newPage();
          const response = await page.goto('/');
          expect(response?.status()).toBe(200);
          await expect(page).toHaveURL(target.href);
          await expect(page.locator('html')).toHaveAttribute(
            'data-theme',
            colorScheme,
          );
          await expect(page.locator('html')).toHaveCSS(
            'color-scheme',
            colorScheme,
          );
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(
            landingCopy.hero.title,
          );
          await page.evaluate(async () => {
            await document.fonts.ready;
          });
          const name = info.project.name + '-' + colorScheme;
          const screenshot = (suffix: string, fullPage = false) =>
            page.screenshot({
              path: join(evidence, 'screens', name + '-' + suffix + '.png'),
              animations: 'disabled',
              fullPage,
              scale: 'css',
            });
          await screenshot('hero');
          await screenshot('full', true);
          if (port !== null) await detect(page, port, name);
          await page.keyboard.press('Tab');
          await page.keyboard.press('Tab');
          await page.keyboard.press('Tab');
          const heroAction = page.locator('.landing-hero a');
          const installButton = page.getByRole('button', {
            name: 'ثبّت التطبيق',
          });
          if (await installButton.isVisible()) {
            await expect(installButton).toBeFocused();
            await page.keyboard.press('Tab');
          }
          await expect(heroAction).toBeFocused();
          await screenshot('focus');
          const install = page
            .locator('summary')
            .filter({ hasText: 'كيف أثبّت روزنامة؟' });
          await install.click();
          await expect(install.locator('..').getByRole('list')).toBeVisible();
          await screenshot('install');
        } finally {
          await context.close();
        }
      } finally {
        if (port !== null) await auditBrowser.close();
      }
    },
  );
}
