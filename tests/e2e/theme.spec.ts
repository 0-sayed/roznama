import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import deck from '../../planning/context/design/copy-deck.json';
import { requiredFixture } from '../fixtures/calendar/seed';
import { contrastRatio } from './choice-contrast';
import {
  blockExternalBrowserRequests,
  removeCalendarUser,
  signInForCalendar,
} from './calendar-fixtures';

test.use({ colorScheme: 'dark', serviceWorkers: 'block', trace: 'off' });

const name = {
  system: 'المظهر، تلقائي (حسب الجهاز)',
  light: 'المظهر، فاتح',
  dark: 'المظهر، داكن',
};

async function expectPalette(page: Page, scheme: 'light' | 'dark') {
  const [background, chrome] =
    scheme === 'light'
      ? ['rgb(247, 245, 239)', '#F7F5EF']
      : ['rgb(16, 24, 32)', '#101820'];
  await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
  await expect(page.locator('body')).toHaveCSS('background-color', background);
  const [text, surface] = await page.locator('body').evaluate((body) => {
    const { color, backgroundColor } = getComputedStyle(body);
    return [color, backgroundColor] as const;
  });
  expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
  await expect
    .poll(() =>
      page.locator('meta[name="theme-color"]').evaluateAll((tags) =>
        tags
          .filter((tag) => {
            const media = tag.getAttribute('media');
            return media === null || matchMedia(media).matches;
          })
          .map((tag) => tag.getAttribute('content')),
      ),
    )
    .toEqual([chrome]);
}

const colorSchemeMeta = 'meta[name="color-scheme"]';

test('a theme change refreshes the route and survives Back and Forward', async ({
  page,
  context,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  await blockExternalBrowserRequests(context, origin);
  await page.goto('/');
  await page
    .locator('.landing-hero')
    .getByRole('link', { name: deck.landing.hero.start })
    .click();
  await expect(page).toHaveURL(origin + '/build');
  await expectPalette(page, 'dark');
  await page.goBack();
  await expect(page).toHaveURL(origin + '/');

  const refreshed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/' &&
      response.request().headers().rsc === '1' &&
      response.ok(),
    { timeout: 5000 },
  );
  await Promise.all([
    refreshed,
    page.getByRole('button', { name: name.system, exact: true }).click(),
  ]);
  await expectPalette(page, 'light');
  await expect(page.locator(colorSchemeMeta)).toHaveAttribute(
    'content',
    'light',
  );

  await page.goForward();
  await expect(page).toHaveURL(origin + '/build');
  await expectPalette(page, 'light');
  await expect(page.locator(colorSchemeMeta)).toHaveAttribute(
    'content',
    'light',
  );
  await page.goBack();
  await expect(page).toHaveURL(origin + '/');
  await expectPalette(page, 'light');
  await expect(page.getByRole('button', { name: name.light })).toBeVisible();
});

test.describe('server theme metadata', () => {
  test.use({ javaScriptEnabled: false });

  for (const scheme of ['light', 'dark'] as const) {
    test(
      'forces ' + scheme + ' against the OS without JavaScript',
      async ({ page, context, baseURL }) => {
        const origin = requiredFixture(baseURL);
        await blockExternalBrowserRequests(context, origin);
        await page.emulateMedia({
          colorScheme: scheme === 'light' ? 'dark' : 'light',
        });
        await context.addCookies([
          { name: 'roznama-theme', value: scheme, url: origin },
        ]);
        await page.goto('/');
        await expect(page.locator('html')).toHaveAttribute(
          'data-theme',
          scheme,
        );
        await expectPalette(page, scheme);
        await expect(page.locator(colorSchemeMeta)).toHaveAttribute(
          'content',
          scheme,
        );
      },
    );
  }
});

test('the landing keyboard toggle overrides the OS and survives reload and navigation', async ({
  page,
  context,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  await blockExternalBrowserRequests(context, origin);
  await page.goto('/');
  await expect(page.locator('html[data-theme]')).toHaveCount(0);
  await expectPalette(page, 'dark');
  const toggle = page
    .locator('header')
    .getByRole('button', { name: /^المظهر،/ });
  await expect(toggle).toHaveAccessibleName(name.system);
  const hit = requiredFixture(await toggle.boundingBox());
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  await page
    .getByRole('banner')
    .getByRole('link', { name: deck.landing.signIn })
    .focus();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAccessibleName(name.light);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expectPalette(page, 'light');
  const cookie = requiredFixture(
    (await context.cookies(origin)).find(
      ({ name }) => name === 'roznama-theme',
    ),
  );
  expect(cookie).toMatchObject({ value: 'light', sameSite: 'Lax', path: '/' });
  await page.reload();
  await expect(toggle).toHaveAccessibleName(name.light);
  await expectPalette(page, 'light');
  const html = await (await context.request.get('/build')).text();
  expect(html).toMatch(/<html\b[^>]*\bdata-theme="light"/);
  await page
    .locator('.landing-hero')
    .getByRole('link', { name: deck.landing.hero.start })
    .click();
  await expect(page).toHaveURL(/\/build$/);
  await expectPalette(page, 'light');
});

test('an invalid cookie uses System on the first response', async ({
  context,
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  await blockExternalBrowserRequests(context, origin);
  await context.addCookies([
    { name: 'roznama-theme', value: 'Dark', url: origin },
  ]);
  const response = requiredFixture(await page.goto('/'));
  expect(await response.text()).not.toMatch(/<html\b[^>]*\bdata-theme=/);
  await expect(page.getByRole('button', { name: name.system })).toBeVisible();
  await expectPalette(page, 'dark');
  await expect(page.locator(colorSchemeMeta)).toHaveAttribute(
    'content',
    'light dark',
  );
});

test('the calendar header and Settings radios share the device choice', async ({
  page,
  context,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const email = 't008-theme-' + randomUUID() + '@example.test';
  await blockExternalBrowserRequests(context, origin);
  await page.emulateMedia({ colorScheme: 'light' });
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    await page.goto('/calendar');
    await expectPalette(page, 'light');
    const toggle = page
      .locator('header')
      .getByRole('button', { name: /^المظهر،/ });
    await toggle.focus();
    await toggle.press('Enter');
    await expect(toggle).toHaveAccessibleName(name.light);
    await toggle.press('Enter');
    await expect(page.getByRole('button', { name: name.dark })).toBeFocused();
    await expectPalette(page, 'dark');
    const html = await (await context.request.get('/settings')).text();
    expect(html).toMatch(/<html\b[^>]*\bdata-theme="dark"/);
    await page.getByRole('link', { name: deck.calendar.settingsAria }).click();
    const group = page.getByRole('group', { name: 'المظهر', exact: true });
    const system = group.getByRole('radio', { name: 'تلقائي (حسب الجهاز)' });
    await expect(group.getByRole('radio', { name: 'داكن' })).toBeChecked();
    await expect(page.getByRole('button', { name: name.dark })).toBeVisible();
    await system.focus();
    await system.press('Space');
    await expect(system).toBeChecked();
    await expect(page.getByRole('button', { name: name.system })).toBeVisible();
    await expect(page.locator('html[data-theme]')).toHaveCount(0);
    await expectPalette(page, 'light');
    await expect(page.locator(colorSchemeMeta)).toHaveAttribute(
      'content',
      'light dark',
    );
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectPalette(page, 'dark');
    await page.reload();
    await expect(system).toBeChecked();
    await expect(page.locator('html[data-theme]')).toHaveCount(0);
  } finally {
    await removeCalendarUser(email);
  }
});
