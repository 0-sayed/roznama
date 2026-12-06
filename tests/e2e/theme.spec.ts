import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  blockExternalBrowserRequests,
  removeCalendarUser,
  signInForCalendar,
} from './calendar-fixtures';
import { requiredFixture } from '../fixtures/calendar/seed';

test('renders the client dark palette before scripts, independent of OS and old cookies', async ({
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
    await context.addCookies([
      { name: 'roznama-theme', value: 'light', url: origin },
    ]);
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      'rgb(10, 20, 17)',
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#0A1411',
    );
    await expect(page.locator('html[data-theme]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /المظهر/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Settings only offers account and reminder preferences', async ({
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    await page.goto('/settings');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(page.getByRole('group', { name: 'المظهر' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /المظهر/ })).toHaveCount(0);
  } finally {
    await removeCalendarUser(email);
  }
});
