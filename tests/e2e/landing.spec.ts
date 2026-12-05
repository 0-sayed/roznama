import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import deck from '../../planning/context/design/copy-deck.json';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  seedCalendarBrowser,
  setCalendarChoices,
  removeCalendarUser,
  signInForCalendar,
} from './calendar-fixtures';
import { contrastRatio, expectEventBadgeContrast } from './choice-contrast';
import { expectRtlIcon } from './rtl-icons';

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new Error('Missing test value');
  return value;
}

test('keeps the phone landing compact and reflows at 320px', async ({
  page,
  baseURL,
}) => {
  await blockExternalBrowserRequests(page.context(), required(baseURL));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  expect(
    await page.locator('body').evaluate((body) => body.scrollHeight),
  ).toBeLessThanOrEqual(2400);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/', '/build']) {
    await page.goto(path);
    expect(
      await page
        .locator('html')
        .evaluate((root) => root.scrollWidth - root.clientWidth),
    ).toBe(0);
  }
});

test('uses the desktop width for landing and builder', async ({
  page,
  baseURL,
}) => {
  await blockExternalBrowserRequests(page.context(), required(baseURL));
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ['/', '/build']) {
    await page.goto(path);
    expect(
      required(await page.getByRole('main').boundingBox()).width,
    ).toBeGreaterThanOrEqual(880);
  }
});

test('loads the Arabic title and body fonts from the app', async ({
  page,
  baseURL,
}) => {
  const origin = required(baseURL);
  await blockExternalBrowserRequests(page.context(), origin);
  const fonts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fonts.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('body')).toHaveCSS('font-size', '17px');
  await expect(page.locator('body')).toHaveCSS(
    'font-family',
    /Noto Sans Arabic/,
  );
  await expect(page.locator('.landing-hero h1')).toHaveCSS(
    'font-family',
    /Noto Naskh Arabic/,
  );
  await expect(page.locator('.calendar-card-title').first()).toHaveCSS(
    'font-family',
    /Noto Naskh Arabic/,
  );
  const loaded = await page.evaluate(async () => {
    const families = await Promise.all([
      document.fonts.load('400 17px "Noto Sans Arabic"', 'روزنامة'),
      document.fonts.load('600 32px "Noto Naskh Arabic"', 'روزنامة'),
    ]);
    return families.map((faces) =>
      faces.some((face) => face.status === 'loaded'),
    );
  });
  expect(loaded).toEqual([true, true]);
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.every((url) => new URL(url).origin === origin)).toBe(true);
});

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
    ['property', 'og:image', origin + '/icons/roznama-512.png?v=t010'],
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

const lead = 'مواعيد النفاذ ونهاية الاستطلاعات، بالهجري والميلادي.';
const installQuestion = 'كيف أثبّت روزنامة؟';

const sampleRows = [
  [
    'نفاذ',
    '2027-02-09',
    'الثلاثاء، 9 فبراير 2027',
    '2 رمضان 1448 هـ',
    'جريدة أم القرى',
  ],
  [
    'تذكير',
    '2027-02-17',
    'الأربعاء، 17 فبراير 2027',
    '10 رمضان 1448 هـ',
    'منصة استطلاع',
  ],
  [
    'انتهاء الاستطلاع',
    '2027-02-20',
    'السبت، 20 فبراير 2027',
    '13 رمضان 1448 هـ',
    'منصة استطلاع',
  ],
] as const;

function landingPreview(page: Page) {
  return page.getByRole('region', { name: 'مثال من الروزنامة' });
}

async function expectSampleAgenda(page: Page) {
  const preview = landingPreview(page);
  const table = preview.getByRole('table');
  await expect(table).toHaveAccessibleName('فبراير 2027');
  await expect(table.getByRole('columnheader')).toHaveCount(7);
  await expect(table.locator('[data-sample-day]')).toHaveCount(28);
  await expect(table.locator('[data-event-count="1"]')).toHaveCount(3);
  const cards = preview.getByRole('article');
  await expect(cards).toHaveCount(3);
  for (const [
    index,
    [badge, day, gregorian, hijri, source],
  ] of sampleRows.entries()) {
    const card = cards.nth(index);
    const time = card.locator('time');
    await expect(time).toHaveAttribute('datetime', day);
    await expect(time).toHaveText(gregorian);
    for (const text of [badge, 'مثال', hijri, source]) {
      await expect(card.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(
      table.locator('[data-sample-day="' + day + '"] .calendar-cell-dots span'),
    ).toHaveCount(1);
  }
  await expect(cards.nth(1)).toHaveCSS('border-top-style', 'solid');
  await expect(cards.nth(1)).toHaveCSS(
    'background-color',
    await cards
      .first()
      .evaluate((card) => getComputedStyle(card).backgroundColor),
  );
  await expect(
    preview.locator('a, button, input, select, [tabindex]'),
  ).toHaveCount(0);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe('T008 landing ' + colorScheme, () => {
    test.use({ colorScheme, serviceWorkers: 'block' });

    test('closing action and sample badges meet contrast requirements', async ({
      page,
      baseURL,
    }, info) => {
      await blockExternalBrowserRequests(page.context(), required(baseURL));
      await page.goto('/');
      const band = page.locator('.landing-closing');
      const action = band.getByRole('link', { name: deck.landing.hero.start });
      await expect(action).toBeVisible();
      const background = await band.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      const edge = await action.evaluate((el) => {
        const style = getComputedStyle(el);
        const hasBorder =
          style.borderTopStyle === 'solid' &&
          Number.parseFloat(style.borderTopWidth) > 0;
        return hasBorder ? style.borderTopColor : style.backgroundColor;
      });
      expect(background).toMatch(/^rgb\(/);
      expect(edge).toMatch(/^rgb\(/);
      expect(contrastRatio(edge, background)).toBeGreaterThanOrEqual(3);
      const colors = await action.evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el);
        return [color, backgroundColor] as const;
      });
      expect(contrastRatio(...colors)).toBeGreaterThanOrEqual(4.5);
      await page.keyboard.press('Tab');
      await action.focus();
      const focus = await action.evaluate((el) => {
        const { outlineColor, outlineStyle } = getComputedStyle(el);
        return { outlineColor, outlineStyle };
      });
      expect(focus.outlineStyle).toBe('solid');
      expect(
        contrastRatio(focus.outlineColor, background),
      ).toBeGreaterThanOrEqual(3);
      await expectEventBadgeContrast(
        landingPreview(page).locator('.calendar-badge'),
        colorScheme,
        ['effective', 'reminder', 'consultation_close'],
        info,
      );
    });

    test('shows a complete sample agenda without private or external requests', async ({
      page,
      baseURL,
    }) => {
      const external: string[] = [];
      const privatePaths: string[] = [];
      const errors: string[] = [];
      await blockExternalBrowserRequests(
        page.context(),
        required(baseURL),
        (url) => {
          external.push(new URL(url).origin);
        },
      );
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (/^\/(?:api|calendar)(?:\/|$)/.test(path)) privatePaths.push(path);
      });
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto('/');
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        deck.landing.hero.title,
      );
      await expect(page.getByText(lead, { exact: true })).toBeVisible();
      await expect(page.getByText(deck.landing.hero.footer)).toBeVisible();
      const mark = page
        .getByRole('banner')
        .getByRole('img', { name: 'روزنامة الأنظمة' });
      await expect(mark).toBeVisible();
      await expect(mark.locator('use')).toHaveAttribute(
        'href',
        '/brand/roznama-wordmark-mono.svg#wordmark',
      );
      await expect
        .poll(() =>
          mark.evaluate((logo) =>
            logo instanceof SVGSVGElement ? logo.getBBox().width : 0,
          ),
        )
        .toBeGreaterThan(0);
      await expect(mark).toHaveAttribute('focusable', 'false');
      for (const selector of ['.landing-hero', '.landing-closing']) {
        await expect(
          page
            .locator(selector)
            .getByRole('link', { name: deck.landing.hero.start }),
        ).toHaveAttribute('href', '/build');
      }
      await expectSampleAgenda(page);
      expect(external).toEqual([]);
      expect(privatePaths).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('fits the hero and keeps the first card directly below the mobile action', async ({
      page,
      baseURL,
    }) => {
      await blockExternalBrowserRequests(page.context(), required(baseURL));
      await page.goto('/');
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      const heading = page.getByRole('heading', { level: 1 });
      const hero = page.locator('.landing-hero');
      const action = hero.getByRole('link', { name: deck.landing.hero.start });
      const preview = landingPreview(page);
      const viewport = required(page.viewportSize());
      const cta = required(await action.boundingBox());
      const intro = required(
        await hero.getByText(lead, { exact: true }).boundingBox(),
      );
      const card = required(
        await preview.getByRole('article').first().boundingBox(),
      );
      const table = required(await preview.getByRole('table').boundingBox());
      expect(cta.height).toBeGreaterThanOrEqual(44);
      expect(cta.y - intro.y - intro.height).toBeLessThanOrEqual(48);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(viewport.width + 1);
      const size = await heading.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      );
      if (viewport.width === 390) {
        expect(size).toBeGreaterThanOrEqual(32);
        expect(card.y - cta.y - cta.height).toBeGreaterThanOrEqual(0);
        expect(card.y - cta.y - cta.height).toBeLessThanOrEqual(64);
        expect(card.y + card.height).toBeLessThanOrEqual(viewport.height);
        const last = required(
          await preview.getByRole('article').last().boundingBox(),
        );
        expect(table.y).toBeGreaterThanOrEqual(last.y + last.height);
      } else {
        expect(size).toBeGreaterThanOrEqual(48);
        const copyBox = required(
          await hero.locator('.landing-intro').boundingBox(),
        );
        const previewBox = required(await preview.boundingBox());
        expect(copyBox.x).toBeGreaterThanOrEqual(
          previewBox.x + previewBox.width - 1,
        );
        expect(table.y + table.height).toBeLessThanOrEqual(viewport.height);
      }
    });

    test('keeps source trust and reminder options and both actions open the builder', async ({
      page,
      baseURL,
    }) => {
      await blockExternalBrowserRequests(page.context(), required(baseURL));
      await page.goto('/');
      const copy = deck.landing;
      await expect(page.locator('main > section > h2')).toHaveText([
        copy.sources.title,
        'كيف توصلك المواعيد؟',
        copy.faq.title,
        'خلّ المواعيد اللي تهمّك في روزنامتك.',
      ]);
      const channels = page.locator('.landing-channels');
      await expect(channels.getByRole('heading', { level: 3 })).toHaveText([
        deck.shared.channels.email,
        'إشعارات التطبيق',
        'تقويم Apple وGoogle',
      ]);
      await expect(channels.locator('p')).toHaveText([
        'تذكير على بريدك قبل الموعد.',
        'إشعارات على الجوال والكمبيوتر بعد تفعيلها.',
        'أضف مواعيد روزنامة لتقويمك من الإعدادات.',
      ]);
      if (required(page.viewportSize()).width < 640) {
        const feed = channels.getByRole('article').filter({
          has: page.getByRole('heading', { name: 'تقويم Apple وGoogle' }),
        });
        const title = required(await feed.getByRole('heading').boundingBox());
        const body = required(await feed.locator('p').boundingBox());
        expect(body.y).toBeGreaterThanOrEqual(title.y + title.height);
        expect(body.width).toBeCloseTo(title.width, 0);
      }
      const header = page.getByRole('banner');
      const footer = page.getByRole('contentinfo');
      for (const area of [header, footer]) {
        await expect(
          area.getByRole('link', { name: copy.signIn }),
        ).toHaveAttribute('href', '/sign-in');
      }
      await expect(
        footer.getByRole('link', { name: 'سياسة الخصوصية' }),
      ).toHaveAttribute('href', '/privacy');
      await expect(
        footer.getByRole('link', { name: 'شروط الاستخدام' }),
      ).toHaveAttribute('href', '/terms');
      await expect(
        footer.getByRole('img', { name: 'روزنامة الأنظمة' }),
      ).toBeVisible();
      const heroAction = page
        .locator('.landing-hero')
        .getByRole('link', { name: copy.hero.start });
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('button', { name: /^المظهر،/ }),
      ).toBeFocused();
      await page.keyboard.press('Tab');
      const installButton = header.getByRole('button', { name: 'ثبّت التطبيق' });
      if (await installButton.isVisible()) {
        await expect(installButton).toBeFocused();
        await page.keyboard.press('Tab');
      }
      await expect(heroAction).toBeFocused();
      await expect(heroAction).toHaveCSS('outline-style', 'solid');
      await expect(
        page.getByRole('button', { name: 'إخفاء التلميح' }),
      ).toHaveCount(0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const faq = page.getByRole('region', { name: copy.faq.title });
      const sources = page.getByRole('region', { name: copy.sources.title });
      expect(required(await faq.boundingBox()).width).toBeCloseTo(
        required(await sources.boundingBox()).width,
        1,
      );
      for (const [question, answer] of copy.faq.items) {
        const summary = page
          .locator('summary')
          .filter({ hasText: required(question) });
        const text = summary
          .locator('..')
          .getByText(required(answer), { exact: true });
        await expect(text).toBeHidden();
        await expectRtlIcon(summary, 'caretDown');
        const icon = required(await summary.locator('svg').boundingBox());
        const label = required(
          await summary.locator('span').first().boundingBox(),
        );
        expect(icon.x + icon.width).toBeLessThan(label.x);
        await expect(summary.locator('svg')).toHaveCSS(
          'transition-duration',
          '0s',
        );
        await summary.focus();
        await summary.press('Enter');
        await expect(text).toBeVisible();
        await expectRtlIcon(summary, 'caretDown', 'matrix(-1, 0, 0, -1, 0, 0)');
        await summary.press('Enter');
        await expect(text).toBeHidden();
        await expectRtlIcon(summary, 'caretDown');
      }
      const install = page
        .locator('summary')
        .filter({ hasText: installQuestion });
      const steps = install.locator('..').locator('ol');
      await expect(steps).toBeHidden();
      await expectRtlIcon(install, 'caretDown');
      await install.press('Enter');
      await expect(steps).toBeVisible();
      await expectRtlIcon(install, 'caretDown', 'matrix(-1, 0, 0, -1, 0, 0)');
      await install.press('Enter');
      await expect(steps).toBeHidden();
      await heroAction.press('Enter');
      await expect(page).toHaveURL(/\/build$/);
      const next = page.getByRole('button', { name: deck.builder.next });
      await expect(next).toBeInViewport();
      if (required(page.viewportSize()).width === 390) {
        await page.getByRole('button', { name: 'عرض الكل (10)' }).click();
        const lastHelp = page
          .getByRole('button', { name: /وش يعني.*انتهاء الاستطلاع/ })
          .last();
        await lastHelp.scrollIntoViewIfNeeded();
        await expect(next).toBeInViewport();
        const help = required(await lastHelp.boundingBox());
        expect(help.y + help.height).toBeLessThanOrEqual(
          required(await next.boundingBox()).y,
        );
      }
      await page.goto('/');
      await page
        .locator('.landing-closing')
        .getByRole('link', { name: copy.hero.start })
        .click();
      await expect(page).toHaveURL(/\/build$/);
      await expect(
        page.getByRole('heading', { name: deck.builder.title }),
      ).toBeVisible();
    });

    test('respects reduced motion', async ({ page, baseURL }) => {
      await blockExternalBrowserRequests(page.context(), required(baseURL));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      const summary = page
        .locator('summary')
        .filter({ hasText: installQuestion });
      for (const locator of [
        page.locator('.landing-hero'),
        landingPreview(page).getByRole('article').first(),
        summary,
      ]) {
        await expect(locator).toHaveCSS('animation-name', 'none');
        await expect(locator).toHaveCSS('transition-duration', '0s');
      }
      await summary.click();
      await expect(summary.locator('..').getByRole('list')).toBeVisible();
    });

    test.describe('server HTML', () => {
      test.use({ javaScriptEnabled: false });
      test('renders sample dates and supports native disclosures and links', async ({
        page,
        baseURL,
      }) => {
        await blockExternalBrowserRequests(page.context(), required(baseURL));
        await page.goto('/');
        await expectSampleAgenda(page);
        const [question, answer] = deck.landing.faq.items[0] ?? [];
        await page
          .locator('summary')
          .filter({ hasText: required(question) })
          .click();
        await expect(
          page.getByText(required(answer), { exact: true }),
        ).toBeVisible();
        await page
          .locator('.landing-hero')
          .getByRole('link', { name: deck.landing.hero.start })
          .click();
        await expect(page).toHaveURL(/\/build$/);
      });
    });
  });
}
