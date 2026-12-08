import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { detectAdmin } from '../fixtures/admin/detector.mjs';
import {
  blockExternalBrowserRequests,
  fixture,
  signInForCalendar,
} from './calendar-fixtures';

test('admin denies anonymous and regular accounts', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('The fixture server origin is required.');
  await blockExternalBrowserRequests(page.context(), baseURL);
  expect((await page.goto('/admin'))?.status()).toBe(404);
  const attempt = () =>
    page.request.post('/api/admin/source-fetch', {
      headers: { origin: baseURL },
      data: { source: 'uqn', mode: 'normal' },
    });
  expect((await attempt()).status()).toBe(403);
  await signInForCalendar(page, {
    baseURL: baseURL,
    email: randomUUID() + '@example.test',
  });
  expect((await page.goto('/admin'))?.status()).toBe(404);
  expect((await attempt()).status()).toBe(403);
});

test('admin queues both fetch modes using the protected action', async ({
  page,
  baseURL,
}, info) => {
  if (!baseURL) throw new Error('The fixture server origin is required.');
  await blockExternalBrowserRequests(page.context(), baseURL);
  await signInForCalendar(page, {
    baseURL: baseURL,
    email: 'admin-queue-' + info.project.name + '@example.test',
  });
  await fixture(baseURL, '/admin/state', { state: 'unavailable' });
  const response = await page.goto('/admin');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toMatch(/private|no-store/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(
    page.getByRole('heading', {
      name: 'إدارة روزنامة الأنظمة السعودية',
      exact: true,
    }),
  ).toBeVisible();
  const request = (source: string, mode: string, origin = baseURL) =>
    page.request.post('/api/admin/source-fetch', {
      headers: { origin },
      data: { source, mode },
    });
  expect(
    (await request('uqn', 'normal', 'https://invalid.example.test')).status(),
  ).toBe(403);
  const source = page.getByRole('region', { name: 'أم القرى', exact: true });
  await source.getByRole('button', { name: 'جلب عادي' }).click();
  await expect(source.getByRole('status')).toHaveText(
    'أضيف الطلب إلى قائمة الانتظار.',
  );
  expect((await request('uqn', 'normal')).status()).toBe(202);
  await source.getByRole('button', { name: 'جلب صامت' }).click();
  await expect(source.getByRole('status')).toHaveText(
    'يوجد طلب قيد الانتظار بوضع مختلف.',
  );
  expect((await request('istitlaa', 'silent')).status()).toBe(202);
});

test('admin renders healthy, incident and unavailable views', async ({
  page,
  baseURL,
}, info) => {
  const directory = process.env.ROZNAMA_T006_EVIDENCE_DIR;
  const width = info.project.name === 'chromium-desktop' ? 1440 : 390;
  await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
  if (!baseURL) throw new Error('The fixture server origin is required.');
  await blockExternalBrowserRequests(page.context(), baseURL);
  await signInForCalendar(page, {
    baseURL: baseURL,
    email: 'admin-state-' + info.project.name + '@example.test',
  });
  try {
    for (const state of ['healthy', 'incident', 'unavailable']) {
      await fixture(baseURL, '/admin/state', { state });
      await page.goto('/admin');
      await expect(
        page.getByRole('heading', { name: 'إدارة روزنامة الأنظمة السعودية' }),
      ).toBeVisible();
      await expect(page).toHaveTitle('الإدارة | روزنامة الأنظمة السعودية');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const users = page.getByRole('region', {
        name: 'المستخدمون',
        exact: true,
      });
      await expect(users.locator('dt').first()).toHaveText('إجمالي المستخدمين');
      await expect(
        users.getByRole('img', { name: 'المستخدمون حسب الدولة' }),
      ).toBeVisible();
      await expect(
        users.getByRole('table', { name: 'عدد المستخدمين في كل دولة' }),
      ).toBeVisible();
      await expect(
        users.getByRole('list', { name: /المستخدمون الجدد أسبوعيًا/ }),
      ).toBeVisible();
      for (const name of ['أم القرى', 'استطلاع']) {
        const source = page.getByRole('region', { name, exact: true });
        await expect(source.locator('dt').first()).toHaveText('البيانات');
        await expect(source.locator('dt').nth(1)).toHaveText('آخر جلب ناجح');
        await expect(source.locator('dd').first()).toHaveCSS(
          'font-weight',
          '600',
        );
        await expect(
          source.getByRole('button', { name: 'جلب عادي' }),
        ).toBeVisible();
        await expect(
          source.getByRole('button', { name: 'جلب صامت' }),
        ).toBeVisible();
      }
      const button = page.getByRole('button', { name: 'جلب عادي' }).first();
      await button.focus();
      await expect(button).toBeFocused();
      await button.blur();
      const backup = page.getByRole('region', { name: 'النسخ الاحتياطي' });
      await expect(backup).toContainText(
        state === 'healthy'
          ? 'نجح'
          : state === 'incident'
            ? 'النسخ الخارجي'
            : 'لا توجد بيانات',
      );
      if (state === 'incident') {
        await expect(
          page.getByText('الجلب متوقف حتى', { exact: true }).first(),
        ).toBeVisible();
        await expect(
          page.getByText('بيانات جزئية', { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText('بيانات غير صالحة', { exact: true }),
        ).toBeVisible();
        await expect(page.locator('main')).not.toContainText('fixture-admin-');
      }
      if (!directory) continue;
      await page.screenshot({
        path: join(directory, `admin-${state}-${String(width)}.png`),
        fullPage: true,
      });
      if (width === 1440) {
        await detectAdmin({
          origin: baseURL,
          cookies: await page.context().cookies(),
          directory,
          executablePath:
            process.env.PUPPETEER_EXECUTABLE_PATH ?? chromium.executablePath(),
          state,
        });
      }
    }
  } finally {
    await fixture(baseURL, '/admin/state', { state: 'unavailable' });
  }
});
