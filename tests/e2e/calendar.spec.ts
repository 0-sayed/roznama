import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { eventHref } from '../../src/modules/calendar/event-link';
import { addDays, riyadhDay } from '../../src/modules/sources/dates';
import {
  requiredFixture,
  type CalendarScenario,
} from '../fixtures/calendar/seed';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  calendarPreferences,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';
import {
  contrastRatio,
  expectEventBadgeContrast,
  expectSelectionContrast,
  setDeviceTheme,
  themeContrastColors,
} from './choice-contrast';
import { expectRtlIcon } from './rtl-icons';

test.use({ trace: 'off', serviceWorkers: 'block' });
test.setTimeout(60_000);
let email: string;
let fixture: Awaited<ReturnType<typeof seedCalendarBrowser>> | undefined;
const blockedUrls = new Set<string>();

async function capture(page: Page, testInfo: TestInfo, state: string) {
  const evidence = process.env.T003_EVIDENCE_DIR;
  if (!evidence) return;
  const directory = join(evidence, 'screens', testInfo.project.name);
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: join(directory, state + '.png'),
    animations: 'disabled',
    scale: 'css',
  });
}

function dayCell(page: Page, day: string) {
  return page.locator('[data-cell-day="' + day + '"]');
}

async function detectLivePage(page: Page, state: string) {
  const { T003_EVIDENCE_DIR, IMPECCABLE_BIN } = process.env;
  if (!T003_EVIDENCE_DIR || !IMPECCABLE_BIN) {
    throw new Error(
      'Set T003_EVIDENCE_DIR and IMPECCABLE_BIN for the live detector',
    );
  }
  const directory = join(T003_EVIDENCE_DIR, 'detector');
  await mkdir(directory, { recursive: true });
  const result = await new Promise<{
    status: number;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    execFile(
      IMPECCABLE_BIN,
      ['detect', '--cdp', '9223', '--target', page.url(), '--json'],
      { timeout: 30_000 },
      (error, stdout, stderr) => {
        resolve({
          status: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout,
          stderr,
        });
      },
    );
  });
  await Promise.all([
    writeFile(join(directory, state + '.json'), result.stdout),
    writeFile(join(directory, state + '.stderr'), result.stderr),
  ]);
  console.info('Impeccable %s exit %d', state, result.status);
  expect([0, 2], state + ' detector exit status').toContain(result.status);
  expect(result.stderr).not.toMatch(/engine unavailable/i);
  expect(JSON.parse(result.stdout)).toBeTruthy();
}

async function openCalendar(
  page: Page,
  baseURL: string,
  scenario: CalendarScenario,
  choices = browserCalendarChoices(),
) {
  fixture = await seedCalendarBrowser(scenario);
  await signInForCalendar(page, { baseURL, email });
  await setCalendarChoices(email, choices);
  await page.getByRole('link', { name: 'افتح روزنامتي' }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  expect(riyadhDay(new Date())).toBe(fixture.today);
  return fixture;
}

test.beforeEach(async ({ context, baseURL }) => {
  email = randomUUID() + '@example.test';
  fixture = undefined;
  blockedUrls.clear();
  await blockExternalBrowserRequests(context, requiredFixture(baseURL), (url) =>
    blockedUrls.add(url),
  );
});

test.afterEach(async () => {
  await fixture?.cleanup();
  await removeCalendarUser(email);
});

test('calendar entry guards anonymous users', async ({ page }) => {
  await page.goto('/calendar');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('historical month opens when both lists are empty', async ({
  page,
  baseURL,
}) => {
  const { records } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'historical-only',
  );
  await expect(
    page.getByRole('heading', { name: 'ما فيه أحداث جديدة الحين' }),
  ).toBeVisible();
  const { day, title } = requiredFixture(records.tooOld);
  await page.goto(
    '/calendar?view=month&month=' + day.slice(0, 7) + '&day=' + day,
  );
  await expect(page.getByRole('grid')).toBeVisible();
  await expect(
    page
      .locator('section[data-day="' + day + '"]')
      .getByText(title, { exact: true }),
  ).toBeVisible();
});

if (process.env.T003_DETECTOR === '1') {
  test.use({
    launchOptions: {
      args: [
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=9223',
      ],
    },
  });
  test.describe('live detector', () => {
    test('checks the calendar, event detail, and builder', async ({
      page,
      baseURL,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium-desktop');
      test.setTimeout(120_000);
      const { records } = await openCalendar(
        page,
        requiredFixture(baseURL),
        'populated',
      );
      await expect(
        page.getByRole('heading', { name: 'روزنامتي', exact: true }),
      ).toHaveCount(1);
      await detectLivePage(page, 'upcoming');

      await page.getByRole('link', { name: 'آخر 30 يوم' }).click();
      await expect(
        page.getByText(requiredFixture(records.boundary).title, {
          exact: true,
        }),
      ).toBeVisible();
      await detectLivePage(page, 'recent');

      await page.getByRole('link', { name: 'الشهر', exact: true }).click();
      await expect(page.getByRole('grid')).toBeVisible();
      await detectLivePage(page, 'month');

      await page.goto(
        '/calendar/events/' +
          encodeURIComponent(requiredFixture(records.unknown).id),
      );
      await expect(
        page.getByRole('heading', {
          name: requiredFixture(records.unknown).title,
        }),
      ).toBeVisible();
      await detectLivePage(page, 'detail');

      await fixture?.cleanup();
      fixture = await seedCalendarBrowser('empty');
      await page.goto('/calendar');
      await expect(
        page.getByRole('heading', { name: 'ما فيه أحداث جديدة الحين' }),
      ).toBeVisible();
      await detectLivePage(page, 'empty');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('link', { name: 'وسّع اختياراتك' }).click();
      await expect(
        page.getByRole('heading', { name: 'أنشئ روزنامتك' }),
      ).toBeVisible();
      await detectLivePage(page, 'build');
      expect([...blockedUrls]).toEqual([]);
    });
  });
}

test('RTL timeline and device time zones', async ({
  page,
  baseURL,
  browser,
}) => {
  const { today, records } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  const storageState = await page.context().storageState();
  const deviceDays = new Set<string>();
  for (const timezoneId of ['Pacific/Honolulu', 'Pacific/Kiritimati']) {
    const context = await browser.newContext({
      baseURL,
      storageState,
      timezoneId,
      serviceWorkers: 'block',
    });
    try {
      await blockExternalBrowserRequests(context, requiredFixture(baseURL));
      const local = await context.newPage();
      await local.goto('/calendar');
      deviceDays.add(
        await local.evaluate(() =>
          new Intl.DateTimeFormat('en-CA').format(new Date()),
        ),
      );
      await expect(
        local.locator('section[data-day="' + today + '"]'),
      ).toContainText('هـ');
      await local
        .getByRole('link', { name: 'آخر 30 يوم', exact: true })
        .click();
      await expect(
        local.getByText(requiredFixture(records.boundary).title, {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        local.getByText(requiredFixture(records.tooOld).title, { exact: true }),
      ).toHaveCount(0);
      await local.getByRole('link', { name: 'الشهر', exact: true }).click();
      await expect(dayCell(local, today)).toHaveAttribute(
        'aria-current',
        'date',
      );
      await expect(
        local.locator('section[data-day="' + today + '"]'),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  }
  expect([...deviceDays].some((day) => day !== today)).toBe(true);
  const blocked = await page.evaluate(() =>
    fetch('https://blocked.invalid/').then(
      () => false,
      () => true,
    ),
  );
  expect(blocked).toBe(true);
  expect([...blockedUrls]).toEqual(['https://blocked.invalid/']);
});

async function expectKeyboardFocus(locator: ReturnType<Page['locator']>) {
  await expect(locator).toBeFocused();
  expect(
    await locator.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).not.toBe('none');
}

async function tabToCalendarControl(
  page: Page,
  locator: ReturnType<Page['locator']>,
) {
  await expect(locator).toBeVisible();
  for (let tabs = 0; tabs < 20; tabs++) {
    await page.keyboard.press('Tab');
    if (await locator.evaluate((element) => element === document.activeElement))
      break;
  }
  await expectKeyboardFocus(locator);
}

test('RTL keyboard and reduced motion', async ({ page, baseURL }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await openCalendar(page, requiredFixture(baseURL), 'populated');
  await expect(page.locator('html[lang="ar"][dir="rtl"]')).toHaveCount(1);
  expect(
    await page.evaluate(() => {
      const root = document.documentElement;
      return {
        overflow: root.scrollWidth - root.clientWidth,
        smooth: getComputedStyle(root).scrollBehavior,
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
      };
    }),
  ).toEqual({ overflow: 0, smooth: 'auto', reduced: true, dark: true });
  const monthLink = page.getByRole('link', { name: 'الشهر', exact: true });
  await page.getByRole('link', { name: 'القائمة', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expectKeyboardFocus(monthLink);
  const card = page.locator('a[data-event-type]').first();
  await card.focus();
  await expectKeyboardFocus(card);
  expect(
    await card.evaluate((element) => getComputedStyle(element).animationName),
  ).toBe('none');
  await page.goto('/calendar?view=month&month=2026-12&day=2026-12-20');
  const previous = page.getByRole('link', { name: 'الشهر السابق' });
  await tabToCalendarControl(page, previous);
  const selected = '2026-12-20';
  await dayCell(page, selected).focus();
  await expectKeyboardFocus(dayCell(page, selected));
  await page.keyboard.press('ArrowLeft');
  const next = addDays(selected, 1);
  await expectKeyboardFocus(dayCell(page, next));
  await expect(
    page.locator('section[data-day="' + selected + '"]'),
  ).toBeVisible();
  await page.keyboard.press('ArrowDown');
  const followingWeek = addDays(next, 7);
  await expectKeyboardFocus(dayCell(page, followingWeek));
  await page.keyboard.press('Enter');
  await expect(
    page.locator('section[data-day="' + followingWeek + '"]'),
  ).toBeVisible();
  await dayCell(page, '2026-12-31').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/month=2027-01&day=2027-01-01/);
  await expectKeyboardFocus(dayCell(page, '2027-01-01'));
  await capture(page, testInfo, 'dark-keyboard');
  await fixture?.cleanup();
  fixture = await seedCalendarBrowser('empty');
  await page.goto('/calendar');
  const widen = page.getByRole('link', { name: 'وسّع اختياراتك' });
  await tabToCalendarControl(page, widen);
});

test('calendar lists apply saved choices, dates and ties', async ({
  page,
  baseURL,
}, testInfo) => {
  const { records, today } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  const heading = page.locator('[data-day="' + today + '"]');
  await expect(heading).toContainText('هـ');
  await expect(
    heading
      .locator('[data-event-type]:not([data-event-type="reminder"])')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-event-type')),
      ),
  ).resolves.toEqual([
    'consultation_close',
    'effective',
    'publication',
    'publication',
    'consultation_open',
    'consultation_open',
  ]);
  await expect(
    page.getByText(requiredFixture(records.excluded).title, { exact: true }),
  ).toHaveCount(0);
  await capture(page, testInfo, 'upcoming');
  await page.getByRole('link', { name: 'آخر 30 يوم' }).click();
  await expect(
    page.getByText(requiredFixture(records.boundary).title, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(requiredFixture(records.tooOld).title, { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[data-event-type=reminder]')).toHaveCount(0);
  await capture(page, testInfo, 'recent');
});

for (const scenario of [
  'recent-only',
  'upcoming-only',
  'empty',
  'empty-stale',
  'stale',
] as const) {
  test(
    'calendar empty and health states: ' + scenario,
    async ({ page, baseURL }, testInfo) => {
      const { records } = await openCalendar(
        page,
        requiredFixture(baseURL),
        scenario,
      );
      if (scenario === 'recent-only') {
        await expect(
          page.getByText('ما فيه أحداث قادمة في اختياراتك الحين.'),
        ).toBeVisible();
        await capture(page, testInfo, 'empty-upcoming');
      }
      if (scenario === 'upcoming-only') {
        await page.getByRole('link', { name: 'آخر 30 يوم' }).click();
        await expect(
          page.getByText('ما فيه أحداث في آخر 30 يوم.'),
        ).toBeVisible();
        await capture(page, testInfo, 'empty-recent');
      }
      if (scenario === 'stale' || scenario === 'empty-stale')
        await expect(
          page.getByText(/تعذّر تحديث المصدر|تحديث المصدر قديم/),
        ).toBeVisible();
      if (scenario === 'stale' || scenario === 'empty-stale') {
        const row = page
          .locator('.calendar-status li[data-degraded="true"]')
          .filter({ hasText: /تعذّر تحديث المصدر|تحديث المصدر قديم/ })
          .first();
        const warning = row.getByText(/تعذّر تحديث المصدر|تحديث المصدر قديم/);
        const lastSuccess = row.locator('time');
        await expect(lastSuccess).toHaveAttribute('datetime', /^\d{4}-/);
        const date = requiredFixture(await lastSuccess.boundingBox());
        const problem = requiredFixture(await warning.boundingBox());
        expect(problem.y).toBeGreaterThanOrEqual(date.y + date.height);
      }
      if (scenario === 'stale')
        await expect(
          page.getByText(requiredFixture(records.tomorrow).title, {
            exact: true,
          }),
        ).toBeVisible();
      if (scenario === 'stale') await capture(page, testInfo, 'stale');
      if (scenario === 'empty' || scenario === 'empty-stale') {
        await expect(
          page.getByRole('heading', { name: 'ما فيه أحداث جديدة الحين' }),
        ).toBeVisible();
        const empty = page.locator('.calendar-empty');
        await expect(empty.locator('p')).toHaveText(
          scenario === 'empty'
            ? 'تظهر هنا المواعيد الجديدة حسب اختياراتك.'
            : 'راجع حالة تحديث المصادر أعلاه.',
        );
        await capture(
          page,
          testInfo,
          scenario === 'empty' ? 'empty-full' : 'empty-stale',
        );
        const before = await calendarPreferences(email);
        const link = page.getByRole('link', { name: 'وسّع اختياراتك' });
        if (testInfo.project.name === 'chromium-desktop') {
          const panel = requiredFixture(await empty.boundingBox());
          const action = requiredFixture(await link.boundingBox());
          expect(action.width).toBeLessThan(panel.width);
          expect(action.x + action.width / 2).toBeCloseTo(
            panel.x + panel.width / 2,
            0,
          );
        }
        await expect(link).toHaveAttribute('href', '/build');
        await link.click();
        await expect(
          page.getByRole('heading', { name: 'أنشئ روزنامتك' }),
        ).toBeVisible();
        expect(await calendarPreferences(email)).toEqual(before);
      }
    },
  );
}

test('keeps month controls and detail rows in both themes', async ({
  page,
  baseURL,
}, testInfo) => {
  const { records, today } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  const record = requiredFixture(records.knownEffect);
  for (const colorScheme of ['light', 'dark'] as const) {
    await setDeviceTheme(page, colorScheme);
    await page.goto('/calendar');
    await expect(page.locator('.calendar-card-title').first()).toHaveCSS(
      'font-family',
      /Noto Naskh Arabic/,
    );
    await expectSelectionContrast(
      page.locator('.calendar-mode a'),
      colorScheme,
    );
    await expectSelectionContrast(
      page.locator('.calendar-tabs a'),
      colorScheme,
    );
    await expectEventBadgeContrast(
      page.locator('.calendar-badge'),
      colorScheme,
      [
        'consultation_close',
        'effective',
        'publication',
        'consultation_open',
        'reminder',
      ],
      testInfo,
    );
    await page.goto('/calendar?view=month');
    await expectSelectionContrast(
      page.locator('.calendar-mode a'),
      colorScheme,
    );
    const previous = page.getByRole('link', {
      name: 'الشهر السابق',
      exact: true,
    });
    const next = page.getByRole('link', { name: 'الشهر القادم', exact: true });
    await expectRtlIcon(previous, 'caretRight');
    await expectRtlIcon(next, 'caretLeft');
    const day = page.locator('[data-cell-day]:not([data-selected])').first();
    await expect(day).toHaveCSS('border-top-width', '0px');
    const marker = dayCell(page, today)
      .locator('.calendar-cell-dots span')
      .first();
    await expect(marker).toHaveCSS(
      'background-color',
      themeContrastColors[colorScheme].primary,
    );
    const markerColors = await marker.evaluate((dot) => {
      const cell = dot.closest('[data-selected]');
      if (!cell) throw new Error('Missing selected calendar cell');
      return [
        getComputedStyle(dot).backgroundColor,
        getComputedStyle(cell).backgroundColor,
      ] as const;
    });
    expect(contrastRatio(...markerColors)).toBeGreaterThanOrEqual(3);
    await capture(page, testInfo, 'month-' + colorScheme);
    await page.keyboard.press('Tab');
    await previous.focus();
    await expectKeyboardFocus(previous);
    await day.focus();
    await expectKeyboardFocus(day);

    await page.goto('/calendar/events/' + encodeURIComponent(record.id));
    await expect(
      page.getByRole('heading', { name: record.title }),
    ).toBeVisible();
    await expectEventBadgeContrast(
      page.locator('.calendar-badge'),
      colorScheme,
      ['effective'],
      testInfo,
    );
    const card = page.locator('.calendar-detail-rows');
    await expect(card).toHaveCSS('border-inline-start-width', '1px');
    await expect(card).toHaveCSS('border-radius', '16px');
    expect(
      await card.locator('dt').evaluateAll((labels) =>
        labels.every((label) => {
          const value = label.nextElementSibling;
          return (
            value !== null &&
            value.getBoundingClientRect().top >
              label.getBoundingClientRect().bottom
          );
        }),
      ),
    ).toBe(true);
    await capture(page, testInfo, 'detail-' + colorScheme);
    const back = page.locator('.onboarding-back');
    await page.keyboard.press('Tab');
    await back.focus();
    await expectKeyboardFocus(back);
  }
});

test('shows the next matching deadline above the phone month grid', async ({
  page,
  baseURL,
}) => {
  const { records } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  const pastDay = requiredFixture(records.tooOld).day;
  const next = requiredFixture(records.sameDayClose);
  const path =
    '/calendar?view=month&month=' + pastDay.slice(0, 7) + '&day=' + pastDay;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  const deadline = page.getByRole('region', { name: 'الموعد القادم' });
  await expect(deadline.getByRole('link')).toContainText(next.title);
  await expect(deadline.locator('time')).toHaveAttribute('datetime', next.day);
  const above = requiredFixture(await deadline.boundingBox());
  expect(above.y + above.height).toBeLessThanOrEqual(
    requiredFixture(await page.getByRole('grid').boundingBox()).y,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(deadline).toBeHidden();
  expect(
    requiredFixture(await page.getByRole('main').boundingBox()).width,
  ).toBeGreaterThanOrEqual(880);
  await page.goto('/settings');
  expect(
    requiredFixture(await page.getByRole('main').boundingBox()).width,
  ).toBeGreaterThanOrEqual(880);

  await setCalendarChoices(email, {
    ...browserCalendarChoices(),
    events: ['publish'],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  await expect(page.getByRole('grid')).toBeVisible();
  await expect(deadline).toHaveCount(0);
});

test('month view uses Riyadh defaults, dates and the selected agenda', async ({
  page,
  baseURL,
}, testInfo) => {
  const { today, records } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
    { ...browserCalendarChoices(), effect: [], close: [] },
  );
  await page.getByRole('link', { name: 'الشهر', exact: true }).click();
  const grid = page.getByRole('grid');
  await expect(grid).toBeVisible();
  await expect(page.locator('[data-cell-day="' + today + '"]')).toHaveAttribute(
    'aria-current',
    'date',
  );
  const selected = page.locator('section[data-day="' + today + '"]');
  await expect(selected).toContainText('هـ');
  const expectedEvents = [
    'consultation_close',
    'effective',
    'publication',
    'publication',
    'consultation_open',
    'consultation_open',
  ];
  await expect(
    selected
      .locator('[data-event-type]:not([data-event-type="reminder"])')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-event-type')),
      ),
  ).resolves.toEqual(expectedEvents);
  const todayCell = page.locator('[data-cell-day="' + today + '"]');
  await expect(todayCell).toHaveAccessibleName(
    new RegExp('أحداث: ' + expectedEvents.length.toString() + '،'),
  );
  await expect(todayCell.locator('.calendar-cell-hijri')).toHaveText(/\d+/);
  await expect(grid.locator('thead th')).toHaveCount(7);
  const hijri = todayCell.locator('.calendar-cell-hijri');
  await expect(hijri).toHaveCSS('font-size', '11px');
  const dots = todayCell.locator('.calendar-cell-dots');
  await expect(dots.locator('span')).toHaveCount(3);
  const numeral = requiredFixture(await hijri.boundingBox());
  const markers = requiredFixture(await dots.boundingBox());
  expect(markers.y - (numeral.y + numeral.height)).toBeGreaterThanOrEqual(3);
  await capture(page, testInfo, 'month');
  const emptyCell = grid
    .locator('[data-cell-day][data-event-count="0"]')
    .first();
  await emptyCell.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('ما فيه أحداث في هذا اليوم.')).toBeVisible();
  await capture(page, testInfo, 'empty-day');
  await page.getByRole('link', { name: 'الشهر القادم' }).click();
  await expect(page.locator('section[data-day$="-01"]')).toBeVisible();
  await page.getByRole('link', { name: 'الشهر السابق' }).click();
  await expect(page.locator('section[data-day="' + today + '"]')).toBeVisible();
  const pastDay = requiredFixture(records.tooOld).day;
  await page.goto(
    '/calendar?view=month&month=' + pastDay.slice(0, 7) + '&day=' + pastDay,
  );
  await expect(
    page.getByText(requiredFixture(records.tooOld).title, { exact: true }),
  ).toBeVisible();
});

test('detail shows legal evidence, consultation actions and stable calendar links', async ({
  page,
  baseURL,
}, testInfo) => {
  const { today, records } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  const unknown = requiredFixture(records.unknown);
  const unknownCard = page.getByRole('link', {
    name: new RegExp(unknown.title),
  });
  await expect(unknownCard).toBeVisible();
  const stableLink = requiredFixture(await unknownCard.getAttribute('href'));
  await unknownCard.click();
  await expect(
    page.getByRole('heading', { name: unknown.title }),
  ).toBeVisible();
  await expect(page.getByText('غير محدد في النص')).toBeVisible();
  await expect(page.getByText('تاريخ البوابة')).toBeVisible();
  await expect(page.getByText('09-12-2026 00:00')).toBeVisible();
  const portal = page
    .locator('.calendar-detail-rows > div')
    .filter({ hasText: 'تاريخ البوابة' });
  const align = await portal.evaluate((row) => {
    const label = row.querySelector('dt');
    const timestamp = row.querySelector('bdi');
    if (!label || !timestamp) throw new Error('Missing portal timestamp');
    const textRange = document.createRange();
    textRange.selectNodeContents(timestamp);
    return {
      direction: getComputedStyle(timestamp).direction,
      edgeGap: Math.abs(
        label.getBoundingClientRect().right -
          textRange.getBoundingClientRect().right,
      ),
    };
  });
  expect(align.edgeGap).toBeLessThan(2);
  expect(align.direction).toBe('ltr');
  await expect(page.getByText(/180/)).toBeVisible();
  const official = page.getByRole('link', {
    name: 'اقرأ النص الرسمي في أم القرى',
  });
  await expect(official).toHaveAttribute('href', unknown.url);
  await expectRtlIcon(official, 'arrowUpLeft');
  await capture(page, testInfo, 'detail-unknown');
  const response = await page.goto(stableLink);
  await expect(
    page.getByRole('heading', { name: unknown.title }),
  ).toBeVisible();
  expect(response?.headers()['cache-control']).toContain('no-store');
  expect(response?.headers()['cache-control']).not.toContain('public');
  await page.getByRole('link', { name: 'رجوع' }).click();
  const month = page.getByRole('link', { name: 'الشهر', exact: true });
  await month.click();
  // The outgoing list also contains today's effective-date link.
  await expect(month).toHaveAttribute('aria-current', 'page');
  const effect = requiredFixture(records.knownEffect);
  const effectLink = page
    .locator('section[data-day="' + today + '"]')
    .getByRole('link', {
      name: new RegExp(effect.title),
    });
  const effectHref = eventHref(effect.id);
  await expect(effectLink).toHaveAttribute('href', effectHref);
  await effectLink.click();
  await expect(page).toHaveURL(effectHref);
  await expect(page.getByText('أساس التاريخ')).toBeVisible();
  await capture(page, testInfo, 'detail');

  for (const [key, action] of [
    ['revisionClose', 'شارك برأيك في منصة استطلاع'],
    ['disabledOpen', 'افتح المشروع في منصة استطلاع'],
    ['closedOpen', 'افتح المشروع في منصة استطلاع'],
  ] as const) {
    const record = requiredFixture(records[key]);
    await page.goto('/calendar/events/' + encodeURIComponent(record.id));
    await expect(page.getByText('فترة الاستطلاع')).toBeVisible();
    await expect(page.getByRole('link', { name: action })).toHaveAttribute(
      'href',
      record.url,
    );
    if (key === 'revisionClose')
      await expect(page.getByText('تغيّر الموعد')).toBeVisible();
    if (key !== 'disabledOpen')
      await capture(
        page,
        testInfo,
        key === 'revisionClose' ? 'detail-open' : 'detail-closed',
      );
  }
});

test('direct link denies unauthenticated and filtered owners without exposing details', async ({
  page,
  browser,
  baseURL,
}) => {
  fixture = await seedCalendarBrowser('populated');
  const record = requiredFixture(fixture.records.unknown);
  const target = '/calendar/events/' + encodeURIComponent(record.id);
  await page.goto(target);
  await expect(page).toHaveURL(/\/sign-in$/);
  await signInForCalendar(page, { baseURL: requiredFixture(baseURL), email });
  await setCalendarChoices(email, browserCalendarChoices());
  await page.goto(target);
  await expect(page.getByRole('heading', { name: record.title })).toBeVisible();
  const other = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const otherEmail = randomUUID() + '@example.test';
  try {
    await blockExternalBrowserRequests(other, requiredFixture(baseURL));
    const otherPage = await other.newPage();
    await signInForCalendar(otherPage, {
      baseURL: requiredFixture(baseURL),
      email: otherEmail,
    });
    for (const href of [
      target,
      '/calendar/events/bad-id',
      '/calendar/events/' +
        encodeURIComponent('00000000-0000-4000-8000-000000000001:publication'),
      '/calendar/events/' +
        encodeURIComponent(record.id.replace('publication', 'effective')),
    ]) {
      await otherPage.goto(href);
      await expect(otherPage).toHaveURL(/\/calendar$/);
      await expect(
        otherPage.getByRole('heading', { name: record.title }),
      ).toHaveCount(0);
    }
  } finally {
    await other.close();
    await removeCalendarUser(otherEmail);
  }
});

test('source chips filter list, reminders, month dots and deadline without losing URL state', async ({
  page,
  baseURL,
}) => {
  const { records, today } = await openCalendar(
    page,
    requiredFixture(baseURL),
    'populated',
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(
    page
      .getByRole('navigation', { name: 'الفترة' })
      .getByRole('link', { name: 'القادمة', exact: true }),
  ).toBeVisible();
  const group = page.getByRole('navigation', { name: 'مصدر الأحداث' });
  const all = group.getByRole('link', { name: 'الكل', exact: true });
  const gazette = group.getByRole('link', { name: 'أم القرى', exact: true });
  const consultation = group.getByRole('link', {
    name: 'استطلاع',
    exact: true,
  });
  const title = (record: keyof typeof records) =>
    requiredFixture(records[record]).title;
  await expect(all).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('link', { name: 'القادمة', exact: true }),
  ).toBeVisible();
  await gazette.click();
  await expect(page).toHaveURL(/source=uqn$/);
  await expect(page.getByText(title('todayA'), { exact: true })).toBeVisible();
  await expect(
    page.getByText(title('sameDayOpen'), { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'آخر 30 يوم', exact: true }).click();
  await expect(page).toHaveURL(/tab=recent&source=uqn$/);
  await page.goBack();
  await expect(gazette).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'الشهر', exact: true }).click();
  await expect(page).toHaveURL(/view=month&source=uqn$/);
  await expect(page.locator('.calendar-next-deadline')).toContainText(
    title('knownEffect'),
  );
  const cell = dayCell(page, today);
  const gazetteCount = Number(await cell.getAttribute('data-event-count'));
  expect(gazetteCount).toBeGreaterThan(0);
  await consultation.click();
  await expect(consultation).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.calendar-next-deadline')).toContainText(
    title('sameDayClose'),
  );
  const consultationCount = Number(await cell.getAttribute('data-event-count'));
  expect(consultationCount).toBeGreaterThan(0);
  await expect(page.locator('.calendar-month')).not.toContainText(
    title('todayA'),
  );
  await page.reload();
  await expect(consultation).toHaveAttribute('aria-current', 'page');
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).resolves.toBe(true);
  await all.click();
  await expect(cell).toHaveAttribute(
    'data-event-count',
    String(gazetteCount + consultationCount),
  );
  await page.goto('/calendar?source=unknown');
  await expect(all).toHaveAttribute('aria-current', 'page');
});

test('an empty source keeps the controls and displays a source-specific message', async ({
  page,
  baseURL,
}) => {
  await openCalendar(page, requiredFixture(baseURL), 'upcoming-only');
  await page.goto('/calendar?source=istitlaa');
  await expect(
    page.getByText('ما فيه أحداث من استطلاع في هذه الفترة.'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'الشهر', exact: true }).click();
  await expect(page.locator('.calendar-grid')).toBeVisible();
  await expect(
    page.getByText('ما فيه أحداث من استطلاع في هذا اليوم.'),
  ).toBeVisible();
  await expect(page.locator('.calendar-next-deadline')).toHaveCount(0);
  await page.getByRole('link', { name: 'الكل', exact: true }).click();
  await expect(page).toHaveURL('/calendar?view=month');
});
