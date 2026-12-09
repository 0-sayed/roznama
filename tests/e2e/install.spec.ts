import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { requiredFixture } from '../fixtures/calendar/seed';
import { removeCalendarUser, signInForCalendar } from './calendar-fixtures';

const title = 'ثبّت التطبيق';
const card = (page: Page) => page.getByRole('region', { name: title });
const sheet = (page: Page) => page.getByRole('dialog', { name: title });
const headerButton = (page: Page) =>
  page.locator('header').getByRole('button', { name: title });

async function mockPrompt(page: Page) {
  return page.evaluate(() => {
    const event = Object.assign(
      new Event('beforeinstallprompt', { cancelable: true }),
      {
        prompt: () => {
          document.documentElement.dataset.prompted = 'true';
          return Promise.resolve({ outcome: 'dismissed' });
        },
      },
    );
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test('early Chromium offer survives hydration and is consumed on tap', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/reminders', async (route) => {
    const response = await route.fetch();
    const earlyPrompt = `<script>
      const event = new Event('beforeinstallprompt', { cancelable: true });
      event.prompt = async () => {
        document.documentElement.dataset.prompted = 'true';
        return { outcome: 'dismissed' };
      };
      window.dispatchEvent(event);
      document.documentElement.dataset.promptCaptured = String(event.defaultPrevented);
    </script>`;
    const body = (await response.text()).replace(
      '</head>',
      `${earlyPrompt}</head>`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto('/reminders');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-prompt-captured', 'true');
  await expect(root).not.toHaveAttribute('data-prompted');
  await card(page).getByRole('button', { name: title }).click();
  await expect(root).toHaveAttribute('data-prompted', 'true');
  await headerButton(page).click();
  await expect(
    sheet(page).getByText('ثبّت روزنامة الأنظمة من قائمة Chrome.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(headerButton(page)).toBeFocused();
});

test('late Chromium offer and appinstalled update all install controls', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reminders');
  await headerButton(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await mockPrompt(page)).toBe(true);
  await headerButton(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-prompted', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(card(page)).toHaveCount(0);
  await expect(headerButton(page)).toHaveCount(0);
  await page.reload();
  await expect(card(page)).toHaveCount(0);
  await expect(headerButton(page)).toHaveCount(0);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'نزّل روزنامة على جوالك' }),
  ).toHaveCount(0);
});

test('Safari instructions, focus return and a fourteen-day card snooze', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  const start = new Date('2026-12-05T10:00:00Z');
  const day = 86_400_000;
  await page.clock.setFixedTime(start);
  await page.goto('/reminders');
  await headerButton(page).click();
  await expect(sheet(page).getByRole('listitem')).toHaveCount(3);
  await expect(sheet(page)).toContainText('إضافة إلى الشاشة الرئيسية');
  await expect(sheet(page)).toContainText('فتح كتطبيق ويب');
  await sheet(page).getByRole('button', { name: 'إغلاق' }).click();
  await expect(headerButton(page)).toBeFocused();
  await card(page).getByRole('button', { name: 'لاحقاً' }).click();
  await page.clock.setFixedTime(new Date(+start + 14 * day - 1));
  await page.reload();
  await expect(card(page)).toHaveCount(0);
  await expect(headerButton(page)).toBeVisible();
  await page.clock.setFixedTime(new Date(+start + 14 * day));
  await page.reload();
  await expect(card(page)).toBeVisible();
});

for (const signal of ['display-mode', 'navigator.standalone'] as const) {
  test(`${signal} hides the install controls`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((signal) => {
      if (signal === 'navigator.standalone') {
        Object.defineProperty(navigator, 'standalone', { value: true });
      } else {
        const matchMedia = window.matchMedia.bind(window);
        window.matchMedia = (query) => {
          const result = matchMedia(query);
          if (query === '(display-mode: standalone)') {
            Object.defineProperty(result, 'matches', { value: true });
          }
          return result;
        };
      }
    }, signal);
    await page.goto('/reminders');
    await expect(headerButton(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
  });
}

test('recognized in-app browsers see external browser guidance', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: navigator.userAgent + ' Instagram',
    });
  });
  await page.goto('/');
  await headerButton(page).click();
  await expect(sheet(page)).toContainText('Safari');
  await expect(sheet(page)).toContainText('Chrome');
  await expect(sheet(page).getByRole('list')).toHaveCount(0);
});

test('notification setup and Settings share the device snooze', async ({
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const email = `${randomUUID()}@example.test`;
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    await expect(card(page)).toBeVisible();
    await page.goto('/settings');
    await card(page).getByRole('button', { name: 'لاحقاً' }).click();
    await page.goto('/onboarding/complete');
    await expect(card(page)).toHaveCount(0);
    await expect(headerButton(page)).toBeVisible();
  } finally {
    await removeCalendarUser(email);
  }
});
