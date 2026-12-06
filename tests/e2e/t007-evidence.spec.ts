import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, statfs, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, devices, expect, test, type Page } from '@playwright/test';
import deck from '../../planning/context/design/copy-deck.json';
import { calendarCopy } from '../../src/modules/calendar/copy';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';
import { notificationCopy, setupCopy } from '../../src/modules/reminders/copy';
import { simulatePush } from '../fixtures/reminders/browser';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  fixture,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';

const root = '/tmp/roznama-t007-evidence';
const enabled = process.env.T007_EVIDENCE_DIR === root;
const detectorPort = '9223';
const run = promisify(execFile);

test.use({ trace: 'off' });

function redactFeedUrls(value: string) {
  return value.replace(/\/cal\/[a-zA-Z0-9._~-]+\.ics/g, '/cal/[redacted].ics');
}

async function checkDisk() {
  for (const disk of ['/', root]) {
    const { bavail, bsize } = await statfs(disk);
    if (bavail * bsize < 1024 ** 3) {
      throw new Error('Evidence stopped because disk space is below 1 GiB');
    }
  }
}

async function detect(page: Page, name: string) {
  let result: { stdout: string; stderr: string };
  let status = 0;
  try {
    result = await run(
      join(homedir(), '.codex/skills/impeccable/scripts/impeccable'),
      ['detect', '--cdp', detectorPort, '--target', page.url(), '--json'],
      { cwd: root, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    );
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      typeof error.code !== 'number' ||
      !('stdout' in error) ||
      typeof error.stdout !== 'string' ||
      !('stderr' in error) ||
      typeof error.stderr !== 'string'
    ) {
      throw error;
    }
    status = error.code;
    result = { stdout: error.stdout, stderr: error.stderr };
  }
  const path = root + '/detector/' + name;
  await writeFile(path + '.json', redactFeedUrls(result.stdout));
  await writeFile(path + '.stderr', redactFeedUrls(result.stderr));
  await writeFile(path + '.exit', String(status) + '\n');
  expect([0, 2]).toContain(status);
  expect(result.stderr + result.stdout).not.toMatch(/engine unavailable/i);
  expect(result.stdout.trim()).not.toBe('');
  const findings: unknown = JSON.parse(result.stdout);
  expect(Array.isArray(findings)).toBe(true);
}

type Capture = (
  name: string,
  fullPage?: boolean,
  scan?: boolean,
) => Promise<void>;

async function captureCalendar(page: Page, capture: Capture) {
  const populated = await seedCalendarBrowser('populated');
  try {
    await page.goto('/calendar');
    await expect(
      page.getByRole('heading', { name: calendarCopy.calendar.title }),
    ).toBeVisible();
    await capture('calendar-list');
    await page.getByRole('link', { name: 'الشهر' }).click();
    await expect(page.getByRole('grid')).toBeVisible();
    await capture('calendar-month');
    await page.locator('[data-cell-day]:not([data-selected])').first().click();
    await expect(page.locator('section[data-day]')).toBeVisible();
    await capture('calendar-selected-day');
    const record = populated.records.knownEffect;
    if (!record) throw new Error('Missing known effective date fixture');
    await page.goto('/calendar/events/' + encodeURIComponent(record.id));
    await expect(
      page.getByRole('heading', { name: record.title }),
    ).toBeVisible();
    await capture('event-clause-date');
    const unknown = populated.records.unknown;
    if (!unknown) throw new Error('Missing conflicting date fixture');
    await page.goto('/calendar/events/' + encodeURIComponent(unknown.id));
    await expect(
      page.getByRole('heading', { name: unknown.title }),
    ).toBeVisible();
    await expect(
      page.getByText('تاريخ البوابة', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('09-12-2026 00:00', { exact: true }),
    ).toBeVisible();
    await capture('event-conflicting-dates');
  } finally {
    await populated.cleanup();
  }

  for (const scenario of ['stale', 'empty-stale'] as const) {
    const seed = await seedCalendarBrowser(scenario);
    try {
      await page.goto('/calendar');
      await expect(
        page.getByText(/تعذّر تحديث المصدر|تحديث المصدر قديم/).first(),
      ).toBeVisible();
      if (scenario === 'empty-stale') {
        await expect(
          page.getByRole('heading', { name: calendarCopy.empty.title }),
        ).toBeVisible();
      }
      await capture('calendar-' + scenario);
      await page.goto('/calendar?view=month');
      const source = page
        .locator('.calendar-status li[data-degraded="true"]')
        .filter({ hasText: /تعذّر تحديث المصدر|تحديث المصدر قديم/ })
        .first();
      const lastSuccess = source.locator('time');
      const warning = source.getByText(/تعذّر تحديث المصدر|تحديث المصدر قديم/);
      await expect(lastSuccess).toHaveAttribute('datetime', /^\d{4}-/);
      const date = await lastSuccess.boundingBox();
      const problem = await warning.boundingBox();
      if (!date || !problem)
        throw new Error('Missing source health details in month view');
      expect(problem.y).toBeGreaterThanOrEqual(date.y + date.height);
      await capture('calendar-month-' + scenario);
    } finally {
      await seed.cleanup();
    }
  }
}

async function captureSettings(page: Page, capture: Capture) {
  await page.goto('/settings/build');
  await expect(
    page.getByRole('heading', { name: deck.builder.editTitle }),
  ).toBeVisible();
  await capture('settings-choices');
  await page.goto('/settings/reminders');
  await expect(
    page.getByRole('heading', { name: 'تعديل التذكيرات' }),
  ).toBeVisible();
  await capture('settings-reminders');
  await page.goto('/settings');
  await expect(
    page.getByRole('heading', { name: deck.settings.title }),
  ).toBeVisible();
  await capture('settings');
  await page.getByRole('button', { name: deck.settings.subscribe }).click();
  const subscription = page.getByRole('dialog', {
    name: deck.subscription.title,
  });
  await expect(subscription).toBeVisible();
  await capture('settings-subscription');
  await subscription.getByRole('button', { name: deck.channel.close }).click();
  await page.getByRole('button', { name: deck.settings.delete }).click();
  const deletion = page.getByRole('dialog', { name: deck.deletion.dialogAria });
  await expect(
    deletion.getByRole('button', { name: deck.deletion.cancel }),
  ).toBeFocused();
  await capture('settings-delete-confirmation');
  await deletion.getByRole('button', { name: deck.deletion.confirm }).click();
  await expect(page.getByRole('status')).toHaveText(
    onboardingCopy.home.deletedToast,
  );
  await capture('landing-after-delete');
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(
    'T007 visual evidence ' + colorScheme,
    async ({ browser, browserName, baseURL }, info) => {
      test.skip(!enabled, 'Set T007_EVIDENCE_DIR to the local evidence folder');
      test.setTimeout(240_000);
      if (!baseURL) throw new Error('Missing fixture origin');
      await mkdir(root, { recursive: true });
      await checkDisk();
      await mkdir(root + '/screens', { recursive: true });
      await mkdir(root + '/detector', { recursive: true });
      const mobile = browserName === 'webkit';
      const group = info.project.name + '-' + colorScheme;
      const auditBrowser = mobile
        ? browser
        : await chromium.launch({
            args: [
              '--remote-debugging-port=' + detectorPort,
              '--remote-debugging-address=127.0.0.1',
              '--disable-background-networking',
              '--disable-component-update',
              '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
            ],
          });
      const context = await auditBrowser.newContext({
        ...(mobile ? devices['iPhone 15'] : devices['Desktop Chrome']),
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        baseURL,
        colorScheme,
        locale: 'ar-SA',
        timezoneId: 'Asia/Riyadh',
        serviceWorkers: 'block',
      });
      const email = 't007-evidence-' + randomUUID() + '@example.test';
      const adminMode = colorScheme === 'light' ? 'state' : 'queue';
      const admin =
        'admin-' + adminMode + '-' + info.project.name + '@example.test';
      try {
        await blockExternalBrowserRequests(context, baseURL);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        const errors: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        page.on('pageerror', (error) => errors.push(error.message));
        const capture: Capture = async (
          screen,
          fullPage = false,
          scan = true,
        ) => {
          await checkDisk();
          await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
          const fits = await page.evaluate(async () => {
            await document.fonts.ready;
            return document.documentElement.scrollWidth <= innerWidth + 1;
          });
          expect(fits, screen + ' fits viewport').toBe(true);
          const name = group + '--' + screen;
          await page.screenshot({
            path: root + '/screens/' + name + '.png',
            animations: 'disabled',
            scale: 'css',
            fullPage,
          });
          if (!mobile && scan) await detect(page, name);
        };

        await page.goto('/');
        await expect(
          page.getByRole('heading', { name: deck.landing.hero.title }),
        ).toBeVisible();
        await capture('landing-hero');
        await capture('landing-full', true, false);
        await page.keyboard.press('Tab');
        await expect(page.locator(':focus-visible')).toHaveCount(1);
        await capture('landing-keyboard', false, false);
        await page
          .locator('.landing-hero')
          .getByRole('link', { name: deck.landing.hero.start })
          .click();
        await expect(
          page.getByRole('heading', { name: deck.builder.title }),
        ).toBeVisible();
        await capture('builder');
        await page
          .getByRole('button', {
            name: onboardingCopy.builder.gazette.helpAria,
          })
          .click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await capture('builder-help');
        await page.keyboard.press('Escape');
        await page.goto('/reminders');
        await expect(
          page.getByRole('heading', { name: deck.reminders.title }),
        ).toBeVisible();
        await capture('reminders');
        await page.goto('/sign-in');
        await expect(
          page.getByRole('heading', { name: deck.signin.title }),
        ).toBeVisible();
        await capture('sign-in');

        if (mobile) await simulatePush(page, { installed: true, allow: false });
        await signInForCalendar(page, { baseURL, email });
        await expect(
          page.getByRole('heading', { name: setupCopy.title }),
        ).toBeVisible();
        await capture(mobile ? 'setup-installed' : 'setup');
        if (mobile) {
          await page.getByRole('button', { name: setupCopy.enable }).click();
          await expect(
            page.getByText(notificationCopy.denied, { exact: true }),
          ).toBeVisible();
          await capture('setup-denied');
        }

        await setCalendarChoices(email, browserCalendarChoices());
        const redirect = await page.request.get('/', { maxRedirects: 0 });
        const headers = redirect.headers();
        expect(redirect.status()).toBe(307);
        expect(headers.location).toBe('/calendar');
        expect(headers['cache-control']).toContain('private');
        expect(headers['cache-control']).toContain('no-store');
        await writeFile(
          root + '/' + group + '--redirect.json',
          JSON.stringify(
            {
              status: redirect.status(),
              location: headers.location,
              cacheControl: headers['cache-control'],
              viewport: page.viewportSize(),
              colorScheme,
            },
            null,
            2,
          ) + '\n',
        );

        await captureCalendar(page, capture);
        await captureSettings(page, capture);
        await signInForCalendar(page, { baseURL, email: admin });
        for (const state of ['healthy', 'incident', 'unavailable'] as const) {
          await fixture(baseURL, '/admin/state', { state });
          await page.goto('/admin');
          await expect(
            page.getByRole('heading', {
              name: 'إدارة روزنامة الأنظمة السعودية',
            }),
          ).toBeVisible();
          await capture('admin-' + state);
        }
        expect(errors).toEqual([]);
      } finally {
        try {
          const results = await Promise.allSettled([
            fixture(baseURL, '/admin/state', { state: 'unavailable' }),
            removeCalendarUser(admin),
            removeCalendarUser(email),
          ]);
          const failures = results.filter(
            (result) => result.status === 'rejected',
          );
          if (failures.length) {
            throw new AggregateError(
              failures.map((failure) => failure.reason),
              'T007 fixture cleanup failed',
            );
          }
        } finally {
          try {
            await context.close();
          } finally {
            if (!mobile) await auditBrowser.close();
          }
        }
      }
    },
  );
}
