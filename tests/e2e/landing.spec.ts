import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import deck from '../../planning/context/design/copy-deck.json';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  seedCalendarBrowser,
  setCalendarChoices,
  removeCalendarUser,
  signInForCalendar,
} from './calendar-fixtures';

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new Error('Missing test value');
  return value;
}

test('home session boundary', async ({
  browser,
  page,
  context,
  playwright,
  baseURL,
}) => {
  const origin = required(baseURL);
  const email = 't007-home-' + randomUUID() + '@example.test';
  await blockExternalBrowserRequests(context, origin);
  const anonymous = await browser.newContext({ baseURL: origin });
  await blockExternalBrowserRequests(anonymous, origin);
  try {
    const first = await anonymous.request.get('/', { maxRedirects: 0 });
    expect(first.status()).toBe(200);
    expect(await first.text()).toContain(deck.home.title);
    await signInForCalendar(page, { baseURL: origin, email });
    const cookies = (await context.cookies(origin)).filter(({ name }) =>
      name.endsWith('better-auth.session_token'),
    );
    expect(cookies).toHaveLength(1);
    const cookie = cookies
      .map(({ name, value }) => name + '=' + value)
      .join('; ');
    const cookieOnly = await playwright.request.newContext({
      baseURL: origin,
      extraHTTPHeaders: { cookie },
    });
    const response = await cookieOnly.get('/', { maxRedirects: 0 });
    const headers = response.headers();
    await cookieOnly.dispose();
    expect(response.status()).toBe(307);
    expect(headers['x-robots-tag']).toContain('noindex');
    expect(new URL(required(headers.location), origin).href).toBe(
      origin + '/calendar',
    );
    expect(headers['cache-control']).toMatch(/\bprivate\b/i);
    expect(headers['cache-control']).toMatch(/\bno-store\b/i);
    expect(headers.vary?.toLowerCase().split(/,\s*/)).toEqual(
      expect.arrayContaining([
        'rsc',
        'next-router-state-tree',
        'next-router-prefetch',
        'next-router-segment-prefetch',
      ]),
    );
    const after = await anonymous.request.get('/', { maxRedirects: 0 });
    expect(after.status()).toBe(200);
    expect(await after.text()).toContain(deck.home.title);
    for (const cookie of await context.cookies()) {
      if (cookie.name.includes('session_token')) {
        await anonymous.addCookies([{ ...cookie, value: 'invalid-session' }]);
      }
    }
    expect(
      (await anonymous.request.get('/', { maxRedirects: 0 })).status(),
    ).toBe(200);
    await page.goto('/');
    await expect(page).toHaveURL(origin + '/calendar');
  } finally {
    await anonymous.close();
    await removeCalendarUser(email);
  }
});

test('approved landing content', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  const copy = deck.landing;
  await blockExternalBrowserRequests(page.context(), required(baseURL));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    copy.hero.title,
  );
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    copy.sources.title,
    copy.steps.title,
    copy.channels.title,
    copy.install.title,
    copy.trust.title,
    copy.faq.title,
  ]);
  await expect(
    page.getByRole('link', { name: copy.hero.start }),
  ).toHaveAttribute('href', '/build');
  const header = page.getByRole('banner');
  const footer = page.getByRole('contentinfo');
  await expect(header.getByRole('link', { name: copy.signIn })).toHaveAttribute(
    'href',
    '/sign-in',
  );
  await expect(footer.getByRole('link')).toHaveCount(1);
  await expect(footer.getByRole('link', { name: copy.signIn })).toHaveAttribute(
    'href',
    '/sign-in',
  );
  await expect(footer.getByText(copy.hero.brand)).toBeVisible();
  await expect(page.getByText(copy.install.hint, { exact: true })).toHaveCount(
    1,
  );
  for (const [question, answer] of copy.faq.items) {
    const summary = page
      .locator('summary')
      .filter({ hasText: required(question) });
    const text = page.getByText(required(answer), { exact: true });
    await summary.focus();
    await summary.press('Enter');
    await expect(text).toBeVisible();
    await summary.press('Enter');
    await expect(text).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('pilot metadata', async ({ page, baseURL }) => {
  const origin = required(baseURL);
  const { metadata } = deck.landing;
  await blockExternalBrowserRequests(page.context(), origin);
  const home = required(await page.goto('/'));
  expect(home.headers()['x-robots-tag']).toContain('noindex');
  await expect(page).toHaveTitle(metadata.title);
  for (const [attribute, key, value] of [
    ['name', 'description', metadata.description],
    ['name', 'twitter:card', 'summary'],
    ['property', 'og:title', metadata.title],
    ['property', 'og:description', metadata.description],
    ['property', 'og:locale', 'ar_SA'],
    ['property', 'og:type', 'website'],
    ['property', 'og:image', origin + '/icons/roznama-512.png'],
    ['property', 'og:image:alt', metadata.imageAlt],
  ] as const) {
    await expect(page.locator(`meta[${attribute}="${key}"]`)).toHaveAttribute(
      'content',
      value,
    );
  }
  await expect(
    page.locator('link[rel="canonical"], meta[property="og:url"]'),
  ).toHaveCount(0);
  for (const path of ['/', '/build', '/sign-in']) {
    const response = await page.goto(path);
    expect(response?.headers()['x-robots-tag']).toContain('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      /\bnoindex\b/,
    );
  }
  for (const path of ['/manifest.webmanifest', '/sw.js', '/api/health']) {
    const response = await page.request.get(path);
    expect(response.headers()['x-robots-tag']).toContain('noindex');
  }
  expect((await page.request.get('/sitemap.xml')).status()).toBe(404);
});

test('landing hint target', async ({ page, baseURL }) => {
  await blockExternalBrowserRequests(page.context(), required(baseURL));
  await page.goto('/');
  const dismiss = page.getByRole('button', { name: deck.home.hideTipAria });
  const minimum = required(page.viewportSize()).width <= 390 ? 44 : 24;
  const target = required(await dismiss.boundingBox());
  expect(target.width).toBeGreaterThanOrEqual(minimum);
  expect(target.height).toBeGreaterThanOrEqual(minimum);
  await dismiss.press('Enter');
  await expect(page.getByText(deck.landing.install.hint)).toBeHidden();
});

test('desktop hero action proximity', async ({ page, baseURL }) => {
  await blockExternalBrowserRequests(page.context(), required(baseURL));
  await page.goto('/');
  const lead = page.getByText(deck.home.lead, { exact: true });
  const cta = page.getByRole('link', { name: deck.home.start });
  const intro = required(await lead.boundingBox());
  const action = required(await cta.boundingBox());
  expect(action.y - (intro.y + intro.height)).toBeLessThanOrEqual(48);
  expect(action.y + action.height).toBeLessThan(
    required(page.viewportSize()).height,
  );
  await page.getByRole('contentinfo').getByRole('link').focus();
  await expect(page.getByRole('contentinfo')).toBeInViewport();
  await cta.press('Enter');
  await expect(page).toHaveURL(/\/build$/);
  const next = page.getByRole('button', { name: deck.builder.next });
  await expect(next).toBeInViewport();
  if (required(page.viewportSize()).width <= 390) {
    await page.getByRole('button', { name: 'عرض الكل (10)' }).click();
    const lastHelp = page
      .getByRole('button', { name: /وش يعني.*انتهاء الاستطلاع/ })
      .last();
    await lastHelp.scrollIntoViewIfNeeded();
    await expect(next).toBeInViewport();
    const help = required(await lastHelp.boundingBox());
    const footer = required(await next.boundingBox());
    expect(help.y + help.height).toBeLessThanOrEqual(footer.y);
  }
});

test('task titles identify each screen', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  const origin = required(baseURL);
  const email = 't007-titles-' + randomUUID() + '@example.test';
  const suffix = ' | ' + deck.landing.metadata.title;
  await blockExternalBrowserRequests(page.context(), origin);
  for (const [path, title] of [
    ['/build', deck.builder.title],
    ['/reminders', deck.reminders.title],
    ['/sign-in', deck.signin.title],
  ] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(title + suffix);
  }
  const seeded = await seedCalendarBrowser('populated');
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    await expect(page).toHaveTitle('روزنامتك جاهزة' + suffix);
    await setCalendarChoices(email, browserCalendarChoices());
    for (const [path, title] of [
      ['/calendar', 'روزنامتي'],
      [
        '/calendar/events/' +
          encodeURIComponent(required(seeded.records.unknown).id),
        'تفاصيل الحدث',
      ],
      ['/settings', deck.settings.title],
      ['/settings/build', deck.builder.editTitle],
      ['/settings/reminders', 'تعديل التذكيرات'],
    ] as const) {
      await page.goto(path);
      await expect(page).toHaveTitle(title + suffix);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        /\bnoindex\b/,
      );
    }
  } finally {
    await removeCalendarUser(email);
    await seeded.cleanup();
  }
  expect(errors).toEqual([]);
});

test('noindex on normalization and non-HTML responses', async ({
  request,
  baseURL,
}) => {
  const origin = required(baseURL);
  for (const path of ['/settings/', '//settings']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await request.fetch(origin + path, {
        method,
        maxRedirects: 0,
      });
      expect(response.status()).toBe(308);
      expect(response.headers().location).toBe('/settings');
      expect(response.headers()['x-robots-tag']).toBe('noindex');
    }
  }
  for (const path of [
    '/api/health',
    '/icons/roznama-512.png',
    '/t007-missing',
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.headers()['x-robots-tag']).toBe('noindex');
  }
});

for (const marker of ['legacy', 'expired', 'unmatched'] as const) {
  test(
    'ignores a ' + marker + ' deletion marker',
    async ({ page, baseURL }) => {
      const origin = required(baseURL);
      await blockExternalBrowserRequests(page.context(), origin);
      await page.addInitScript((kind) => {
        const key = 'roznama:account-deleted';
        const lifetime = kind === 'expired' ? -1 : 10_000;
        const receipt = 'fixture-receipt:' + String(Date.now() + lifetime);
        sessionStorage.setItem(key, kind === 'legacy' ? '1' : receipt);
      }, marker);
      await page.goto(marker === 'expired' ? '/#deleted=fixture-receipt' : '/');
      await expect(page).toHaveURL(origin + '/');
      await expect(
        page.getByRole('heading', { name: deck.home.title }),
      ).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() =>
            sessionStorage.getItem('roznama:account-deleted'),
          ),
        )
        .toBeNull();
      await expect(page.getByRole('status')).toBeEmpty();
    },
  );
}
