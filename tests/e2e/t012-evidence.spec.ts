import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { requiredFixture } from '../fixtures/calendar/seed';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';
import { setDeviceTheme } from './choice-contrast';

const directory = process.env.T012_EVIDENCE_DIR;

test.use({ trace: 'off', serviceWorkers: 'block', reducedMotion: 'reduce' });

test('captures both themes and source filters at phone and desktop widths', async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    !directory || info.project.name !== 'chromium-desktop',
    'Enable local T012 evidence capture',
  );
  test.setTimeout(90_000);
  const origin = requiredFixture(baseURL);
  const email = 't012-' + randomUUID() + '@example.test';
  const calendar = await seedCalendarBrowser('populated');
  const root = requiredFixture(directory);

  async function capture(name: string, fullPage = false) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(requiredFixture(page.viewportSize()).width);
    await page.screenshot({
      path: join(root, `t012-${name}.png`),
      fullPage,
      animations: 'disabled',
      scale: 'css',
      mask: [page.locator('.settings-account')],
      maskColor: '#FDFEFC',
    });
  }

  async function dismissWelcome(page: Page) {
    const welcome = page.locator('.calendar-welcome');
    await expect(welcome).toBeVisible();
    await welcome.getByRole('button').click();
  }

  try {
    await blockExternalBrowserRequests(page.context(), origin);
    await setDeviceTheme(page, 'light', origin);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await capture('landing-light', true);
    await signInForCalendar(page, { baseURL: origin, email });
    await setCalendarChoices(email, browserCalendarChoices());
    await page.goto('/calendar');
    await dismissWelcome(page);
    for (const theme of ['dark', 'light'] as const) {
      await setDeviceTheme(page, theme);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({
          width,
          height: width === 1280 ? 900 : 844,
        });
        await page.goto('/calendar?source=uqn');
        await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
        await expect(
          page.getByRole('link', { name: 'أم القرى', exact: true }),
        ).toHaveAttribute('aria-current', 'page');
        await capture(`calendar-list-${String(width)}-${theme}`);
        await page.goto('/calendar?view=month&source=istitlaa');
        await expect(
          page.getByRole('link', { name: 'استطلاع', exact: true }),
        ).toHaveAttribute('aria-current', 'page');
        await capture(`calendar-month-${String(width)}-${theme}`, true);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    await expect(
      page
        .getByRole('group', { name: 'المظهر' })
        .getByRole('radio', { name: 'فاتح' }),
    ).toBeChecked();
    await capture('settings-theme', true);
  } finally {
    await removeCalendarUser(email);
    await calendar.cleanup();
  }
});
