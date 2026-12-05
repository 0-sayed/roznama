import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, devices, expect, test, type Page } from '@playwright/test';
import { calendarMonthHref } from '../../src/modules/calendar/view';
import { landingCopy } from '../../src/modules/landing/copy';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';
import { settingsCopy } from '../../src/modules/preferences/ui/settings-copy';
import { installTitle } from '../../src/modules/pwa/copy';
import { notificationCopy } from '../../src/modules/reminders/copy';
import { requiredFixture } from '../fixtures/calendar/seed';
import { pushCalls, simulatePush } from '../fixtures/reminders/browser';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';

const evidence = '/tmp/roznama-t010-evidence';
const execute = promisify(execFile);

async function freeLoopbackPort(): Promise<number> {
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
  expect(Array.isArray(JSON.parse(stdout))).toBe(true);
}

test.use({ trace: 'off' });

for (const theme of ['light', 'dark'] as const) {
  test(
    'T010 visual evidence in ' + theme,
    async ({ browser, browserName, baseURL }, info) => {
      test.skip(
        process.env.T010_EVIDENCE_DIR !== evidence,
        'Enable local T010 evidence capture',
      );
      test.setTimeout(360_000);
      const origin = requiredFixture(baseURL);
      await mkdir(join(evidence, 'screens'), { recursive: true });
      await mkdir(join(evidence, 'detector'), { recursive: true });

      const desktop = browserName === 'chromium';
      const port = desktop ? await freeLoopbackPort() : null;
      const auditBrowser =
        port === null
          ? browser
          : await chromium.launch({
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
          baseURL: origin,
          colorScheme: theme === 'dark' ? 'light' : 'dark',
          locale: 'ar-SA',
          timezoneId: 'Asia/Riyadh',
          serviceWorkers: 'block',
        });
        const email = 't010-evidence-' + randomUUID() + '@example.test';
        let calendar:
          Awaited<ReturnType<typeof seedCalendarBrowser>> | undefined;
        let attemptedSignIn = false;
        try {
          await blockExternalBrowserRequests(context, origin);
          await context.addCookies([
            { name: 'roznama-theme', value: theme, url: origin },
          ]);
          const page = await context.newPage();
          page.setDefaultTimeout(10_000);
          await page.addInitScript(() => {
            // Capture the Chrome menu help consistently, even when Chromium offers installation.
            window.addEventListener('beforeinstallprompt', (event) => {
              event.preventDefault();
              event.stopImmediatePropagation();
            });
          });
          await page.route(
            new URL('/api/settings/feed', origin).href,
            (route) =>
              route.fulfill({
                json: {
                  appleUrl: 'webcal://example.test/cal/evidence.ics',
                  copyUrl: 'https://example.test/cal/evidence.ics',
                },
              }),
          );
          const capture = async (screen: string, fullPage = false) => {
            await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
            await expect(page.locator('html')).toHaveAttribute(
              'data-theme',
              theme,
            );
            const fits = await page.evaluate(async () => {
              await document.fonts.ready;
              return document.documentElement.scrollWidth <= innerWidth + 1;
            });
            expect(fits, screen + ' fits viewport').toBe(true);
            const name = info.project.name + '--' + theme + '--' + screen;
            await page.screenshot({
              path: join(evidence, 'screens', name + '.png'),
              animations: 'disabled',
              fullPage,
              scale: 'css',
            });
            if (port !== null) await detect(page, port, name);
          };

          await page.goto('/');
          await expect(
            page.getByRole('heading', { name: landingCopy.hero.title }),
          ).toBeVisible();
          await capture('landing', true);

          await page.goto('/build');
          await expect(
            page.getByRole('heading', { name: onboardingCopy.builder.title }),
          ).toBeVisible();
          await capture('builder', true);
          await page
            .getByRole('button', {
              name: onboardingCopy.builder.gazette.helpAria,
            })
            .click();
          await expect(page.getByRole('dialog')).toBeVisible();
          await capture('builder-help');

          await page.goto('/reminders');
          await page
            .getByRole('region', { name: installTitle })
            .getByRole('button', { name: installTitle })
            .click();
          await expect(
            page.getByRole('dialog', { name: installTitle }).getByRole('list'),
          ).toBeVisible();
          await capture(
            desktop ? 'chrome-install-help' : 'safari-install-help',
          );

          calendar = await seedCalendarBrowser('populated');
          attemptedSignIn = true;
          await signInForCalendar(page, { baseURL: origin, email });
          await setCalendarChoices(email, browserCalendarChoices());
          await page.goto(calendarMonthHref());
          await expect(page.getByRole('grid')).toBeVisible();
          await expect(
            page
              .getByRole('region', { name: 'وش تقدر تسوي في روزنامتك؟' })
              .getByRole('listitem'),
          ).toHaveCount(3);
          await capture('welcome', true);
          await page.getByRole('button', { name: 'إخفاء الترحيب' }).click();
          await expect(
            page.getByRole('button', { name: 'إخفاء الترحيب' }),
          ).toHaveCount(0);
          await capture('calendar-month', true);

          await page.goto('/settings');
          await expect(
            page.getByRole('heading', { name: settingsCopy.title }),
          ).toBeVisible();
          await capture('settings', true);
          await page.goto('/settings?sheet=subscription');
          const feed = page.getByRole('dialog', {
            name: settingsCopy.subscription.title,
          });
          await expect(
            feed.getByRole('link', {
              name: settingsCopy.subscription.addGoogle,
            }),
          ).toHaveAttribute(
            'href',
            'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fexample.test%2Fcal%2Fevidence.ics',
          );
          await capture('calendar-feed');

          await simulatePush(page, { installed: !desktop, allow: false });
          await page.goto('/settings?sheet=channel');
          const channel = page.getByRole('dialog', {
            name: settingsCopy.labels.channel,
          });
          await expect(
            channel.getByText(notificationCopy.beforePrompt),
          ).toBeVisible();
          expect(await pushCalls(page)).toBe(0);
          await capture('permission-before-prompt');
          await channel
            .getByRole('button', {
              name: settingsCopy.channels.push,
              exact: true,
            })
            .click();
          await expect(
            channel.getByText(
              desktop
                ? notificationCopy.permissionHelp.desktop
                : notificationCopy.permissionHelp.ios,
            ),
          ).toBeVisible();
          await expect(
            channel.getByRole('button', {
              name: settingsCopy.channels.email,
              exact: true,
            }),
          ).toBeEnabled();
          await capture('permission-denied');
        } finally {
          await context.close();
          try {
            if (attemptedSignIn) await removeCalendarUser(email);
          } finally {
            await calendar?.cleanup();
          }
        }
      } finally {
        if (port !== null) await auditBrowser.close();
      }
    },
  );
}
