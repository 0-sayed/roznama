import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { renderLoginCodeEmail } from '../../src/modules/auth/login-code-email';
import { eventHref } from '../../src/modules/calendar/event-link';
import { getPool } from '../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../src/server/db/test-safety';
import { requiredFixture } from '../fixtures/calendar/seed';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';

test.use({ trace: 'off' });

test('captures T011 wordmark headers', async ({ page, baseURL }) => {
  const evidence = process.env.T011_EVIDENCE_DIR;
  if (!evidence) {
    test.skip(true, 'Set T011_EVIDENCE_DIR to capture the wordmark headers');
    return;
  }
  const origin = requiredFixture(baseURL);
  const widths = [320, 390, 1280];
  const crops = new Map(widths.map((width) => [width, new Array<Buffer>()]));
  const email = 'wordmark-preview@example.test';
  await mkdir(evidence, { recursive: true });
  await blockExternalBrowserRequests(page.context(), origin);

  async function capture(path: string, selector: string, stacked = true) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(origin + path);
      const header = page.locator(selector);
      const logo = header.getByRole('img', {
        name: 'روزنامة الأنظمة السعودية',
      });
      await expect(logo).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (stacked) {
        expect(
          requiredFixture(await logo.boundingBox()).width,
        ).toBeGreaterThanOrEqual(96);
        await expect
          .poll(() =>
            logo.evaluate((mark: SVGSVGElement) => mark.getBBox().height),
          )
          .toBeGreaterThan(0);
      } else {
        await logo.evaluate((mark: HTMLImageElement) => mark.decode());
      }
      const box = requiredFixture(await header.boundingBox());
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      const screenshot = await page.screenshot({
        clip: { x: 0, y: box.y, width, height: Math.ceil(box.height) },
        animations: 'disabled',
        scale: 'css',
      });
      requiredFixture(crops.get(width)).push(screenshot);
    }
  }

  try {
    await capture('/', '.landing > header', false);
    await capture('/build', '.onboarding-header');
    await capture('/sign-in', '.onboarding-header');
    await capture('/privacy', '.landing > header');
    await signInForCalendar(page, { baseURL: origin, email });
    await setCalendarChoices(email, browserCalendarChoices());
    await capture('/calendar', '.onboarding-header');
    await capture('/settings', '.onboarding-header');

    for (const [width, rows] of crops) {
      let height = 0;
      const layers = [];
      for (const input of rows) {
        layers.push({ input, left: 0, top: height });
        height += (await sharp(input).metadata()).height + 4;
      }
      await sharp({
        create: {
          width,
          height: height - 4,
          channels: 3,
          background: '#26392F',
        },
      })
        .composite(layers)
        .png()
        .toFile(join(evidence, 't011-header-' + String(width) + '.png'));
    }

    await page.setViewportSize({ width: 320, height: 844 });
    await page.setContent(renderLoginCodeEmail('019247', origin).html);
    const masthead = page.locator('.mail-masthead');
    await masthead
      .locator('img')
      .evaluate((mark: HTMLImageElement) => mark.decode());
    await masthead.screenshot({
      path: join(evidence, 't011-wordmark-email.png'),
      scale: 'css',
    });
  } finally {
    await removeCalendarUser(email);
  }
});

test('captures the public demo screens from the private fixture app', async ({
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.T011_CAPTURE !== '1',
    'Run scripts/capture-landing-screens.mjs',
  );
  test.setTimeout(90_000);
  const origin = requiredFixture(baseURL);
  const evidence = process.env.T011_EVIDENCE_DIR;
  const destination = 'public/landing';
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 390, height: 1024 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ar-SA',
    timezoneId: 'Asia/Riyadh',
    reducedMotion: 'reduce',
    colorScheme: 'dark',
    serviceWorkers: 'block',
  });
  const email = 'demo@example.test';
  const lock = await getPool(
    assertSafeTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    ),
  ).connect();
  let seed: Awaited<ReturnType<typeof seedCalendarBrowser>> | undefined;
  try {
    // The stable fixture IDs and demo account are shared across capture runs.
    await expect
      .poll(
        async () => {
          const { rows } = await lock.query<{ locked: boolean }>(
            'select pg_try_advisory_lock(71011) as locked',
          );
          return rows[0]?.locked;
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    seed = await seedCalendarBrowser(
      'populated',
      new Date(requiredFixture(process.env.ROZNAMA_FIXTURE_CLOCK)),
      {
        todayA: 'مذكرة تعاون في الخدمات الرقمية',
        todayB: 'مذكرة تفاهم في تبادل البيانات',
        known: 'تعديل لائحة تنظيمية',
        unknown: 'مذكرة تعاون في التدريب المهني',
        boundary: 'مذكرة تفاهم بشأن تطوير الخدمات',
        tooOld: 'مذكرة تعاون بشأن التدريب',
        otherMonth: 'مذكرة تعاون في دعم المنشآت',
        unclassified: 'قرار بشأن الخدمات المشتركة',
        excluded: 'مرسوم بشأن الاتفاقيات',
        sameDay: 'مشروع لائحة لحماية المستهلك',
        disabled: 'مشروع قواعد الإفصاح',
        closed: 'مشروع ضوابط الخدمات الرقمية',
        revision: 'مشروع لائحة لحوكمة البيانات',
        sector: 'مشروع تنظيم المنصات الرقمية',
      },
    );
    await blockExternalBrowserRequests(context, origin);
    await mkdir(destination, { recursive: true });
    if (evidence) await mkdir(evidence, { recursive: true });
    await removeCalendarUser(email);
    const page = await context.newPage();

    async function capture(target: Page, name: string, asset = false) {
      await target.evaluate(() => document.fonts.ready.then(() => undefined));
      const bytes = await target.screenshot({
        animations: 'disabled',
        scale: asset ? 'device' : 'css',
      });
      if (asset && !evidence) {
        const webp = await sharp(bytes)
          .webp({ quality: 76, effort: 6 })
          .toBuffer();
        expect(webp.byteLength).toBeLessThan(120_000);
        await writeFile(join(destination, name + '.webp'), webp);
      }
      if (evidence)
        await writeFile(join(evidence, 't011-' + name + '.png'), bytes);
    }

    if (evidence) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(origin);
      await expect(page.locator('.landing-phone img').first()).toBeVisible();
      await page
        .locator('.landing-phone img')
        .first()
        .evaluate(async (image) => {
          if (!(image instanceof HTMLImageElement))
            throw Error('Missing demo image');
          await image.decode();
        });
      await capture(page, 'landing-phone');
      await page.setViewportSize({ width: 1440, height: 900 });
      await capture(page, 'landing-desktop');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(origin + '/sign-in');
      await capture(page, 'sign-in');
      await page.setViewportSize({ width: 390, height: 1024 });
    }

    await signInForCalendar(page, { baseURL: origin, email });
    await expect(page.locator('.notification-setup')).toBeVisible();
    await capture(page, 'reminders', true);
    await setCalendarChoices(email, browserCalendarChoices());
    await page.goto(origin + '/calendar?view=month');
    await expect(page.getByRole('grid')).toBeVisible();
    const dismiss = page.getByRole('button', { name: 'إخفاء الترحيب' });
    if (await dismiss.isVisible()) await dismiss.click();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect(page.locator('.calendar-next-deadline')).toBeVisible();
    await capture(page, 'calendar', true);
    await page.goto(
      origin + eventHref(requiredFixture(seed.records.knownEffect).id),
    );
    await expect(
      page.getByRole('heading', {
        name: requiredFixture(seed.records.knownEffect).title,
      }),
    ).toBeVisible();
    await capture(page, 'event', true);
    await page.goto(origin + '/settings');
    await expect(page.locator('.settings-rows').first()).toBeVisible();
    await capture(page, 'settings', true);

    if (evidence) {
      await page.setContent(renderLoginCodeEmail('019247', origin).html);
      await page.locator('.mail-masthead img').evaluate(async (image) => {
        if (!(image instanceof HTMLImageElement))
          throw Error('Missing email wordmark');
        await image.decode();
      });
      await capture(page, 'email');
    }
  } finally {
    try {
      await context.close();
      if (seed) {
        try {
          await removeCalendarUser(email);
        } finally {
          await seed.cleanup();
        }
      }
    } finally {
      lock.release(true);
    }
  }
});
