import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  blockExternalBrowserRequests,
  removeCalendarUser,
  signInForCalendar,
} from './calendar-fixtures';
import { requiredFixture } from '../fixtures/calendar/seed';

test('renders the chosen palette before scripts and defaults to dark with a light OS', async ({
  browser,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const context = await browser.newContext({
    baseURL: origin,
    colorScheme: 'light',
    javaScriptEnabled: false,
    serviceWorkers: 'block',
  });
  try {
    await blockExternalBrowserRequests(context, origin);
    const page = await context.newPage();
    for (const [cookie, scheme, background] of [
      [undefined, 'dark', 'rgb(10, 20, 17)'],
      ['light', 'light', 'rgb(238, 243, 240)'],
      ['system', 'dark', 'rgb(10, 20, 17)'],
    ] as const) {
      if (cookie) {
        await context.addCookies([
          { name: 'roznama-theme', value: cookie, url: origin },
        ]);
      }
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
      await expect(page.locator('body')).toHaveCSS(
        'background-color',
        background,
      );
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
        'content',
        '#0A1411',
      );
    }
  } finally {
    await context.close();
  }
});

test('header and Settings share a device theme across reloads and navigation', async ({
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: /المظهر/ });
    await expect(toggle).toHaveCSS('width', '44px');
    await toggle.click();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await signInForCalendar(page, { baseURL: origin, email });
    await page.goto('/settings');
    const options = page.getByRole('group', { name: 'المظهر' });
    await expect(options.getByRole('radio', { name: 'فاتح' })).toBeChecked();
    await options.getByRole('radio', { name: 'داكن' }).check();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await page.goto('/calendar');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  } finally {
    await removeCalendarUser(email);
  }
});
