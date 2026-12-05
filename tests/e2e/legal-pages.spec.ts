import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';
import { removeCalendarUser, signInForCalendar } from './calendar-fixtures';

const documents = [
  ['/privacy', 'سياسة الخصوصية'],
  ['/terms', 'شروط الاستخدام'],
] as const;

test.use({ trace: 'off' });

for (const [path, title] of documents) {
  test(`${path} is public, readable at 320px, and follows pilot indexing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page).toHaveTitle(new RegExp(title));
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(
      page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
    await expect(page.locator('main time')).toHaveAttribute(
      'datetime',
      '2026-12-05',
    );
    expect(
      await page.getByRole('heading', { level: 2 }).count(),
    ).toBeGreaterThan(1);
    await expect(
      page.getByRole('link', { name: 'تواصل معنا عبر البريد' }),
    ).toHaveAttribute('href', 'mailto:fixture@example.test');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  });
}

test('landing, sign-in, onboarding sign-in and Settings link to both documents', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing fixture origin');
  const email = randomUUID() + '@example.test';
  try {
    for (const path of [
      '/',
      '/sign-in',
      '/sign-in?intent=setup',
      '/settings',
    ]) {
      if (path === '/settings')
        await signInForCalendar(page, { baseURL, email });
      await page.goto(path);
      for (const [url, title] of documents) {
        await expect(
          page.getByRole('link', { name: title, exact: true }),
        ).toHaveAttribute('href', url);
      }
    }
  } finally {
    await removeCalendarUser(email);
  }
});

test('server HTML reflects Google configuration before hydration', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 320, height: 844 });
    for (const path of ['/sign-in', '/sign-in?intent=setup']) {
      await page.goto(path);
      const google = page.getByRole('button', {
        name: 'المتابعة باستخدام حساب Google',
        exact: true,
      });
      await expect(google).toHaveCount(
        process.env.ROZNAMA_TEST_GOOGLE_DISABLED === '1' ? 0 : 1,
      );
      await expect(
        page.getByRole('textbox', { name: onboardingCopy.signin.email }),
      ).toBeVisible();
      if (process.env.ROZNAMA_TEST_GOOGLE_DISABLED === '1') continue;

      const logo = google.locator('svg');
      await expect(logo).toHaveAttribute('aria-hidden', 'true');
      await expect(logo).toHaveCSS('width', '20px');
      expect(
        await logo
          .locator('path[fill]')
          .evaluateAll((paths) =>
            paths.map((path) => path.getAttribute('fill')),
          ),
      ).toEqual(['#EA4335', '#4285F4', '#FBBC05', '#34A853']);
      await expect(google).toHaveCSS('height', '48px');
      await expect(google).toHaveCSS('font-weight', '500');
      await expect(google).toHaveCSS('padding-inline-start', '12px');
      await expect(google).toHaveCSS('column-gap', '10px');
      await expect(google).toHaveCSS('font-family', /^"?Google Sans"?,/);
      const iconBox = await logo.boundingBox();
      const labelBox = await google
        .getByText('المتابعة باستخدام حساب Google')
        .boundingBox();
      if (!iconBox || !labelBox) throw new Error('Missing rendered branding');
      expect(iconBox.x).toBeGreaterThan(labelBox.x + labelBox.width);

      for (const [colorScheme, background, border, ink] of [
        [
          'light',
          'rgb(255, 255, 255)',
          'rgb(116, 119, 117)',
          'rgb(31, 31, 31)',
        ],
        ['dark', 'rgb(19, 19, 20)', 'rgb(142, 145, 143)', 'rgb(227, 227, 227)'],
      ] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(google).toHaveCSS('background-color', background);
        await expect(google).toHaveCSS('border-top-color', border);
        await expect(google).toHaveCSS('border-top-width', '1px');
        await expect(google).toHaveCSS('color', ink);
      }
    }
  } finally {
    await context.close();
  }
});
