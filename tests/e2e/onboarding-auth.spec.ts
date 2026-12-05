import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { onboardingCopy as copy } from '../../src/modules/preferences/onboarding-copy';
import { captureOnboarding } from './onboarding-evidence';
import {
  fixture,
  issue,
  signInForCalendar,
  submitCode,
} from './calendar-fixtures';
import { expectRtlIcon } from './rtl-icons';

test.use({ trace: 'off' });
test.setTimeout(60_000);

const email = () => randomUUID() + '@example.test';

async function routeOAuth(
  context: BrowserContext,
  origin: string,
  address: string,
  verified = true,
) {
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      await route.continue();
    } else if (
      url.origin === 'https://accounts.google.com' &&
      url.pathname === '/o/oauth2/v2/auth'
    ) {
      const { callback } = z.object({ callback: z.url() }).parse(
        await fixture(origin, '/google/authorize', {
          url: url.href,
          profile: { email: address, sub: address, email_verified: verified },
        }),
      );
      await route.fulfill({
        contentType: 'text/html',
        body:
          '<script>location.replace(' +
          JSON.stringify(callback).replaceAll('<', '\\u003c') +
          ')</script>',
      });
    } else {
      await route.abort();
    }
  });
}

async function openSetup(page: Page) {
  await page.goto('/');
  await page
    .locator('.landing-hero')
    .getByRole('link', { name: copy.home.start })
    .click();
  await page.getByRole('button', { name: copy.builder.next }).click();
  const close = page.getByRole('region', {
    name: copy.reminders.closingHeading,
  });
  await close.locator('button[aria-pressed=true]').click();
  await page.getByRole('button', { name: copy.reminders.next }).click();
  await expect(
    page.getByRole('heading', { name: copy.signin.title }),
  ).toBeVisible();
}

test('reauthentication keeps the staged setup intent', async ({ page }) => {
  await openSetup(page);
  await page.goto('/onboarding/complete?via=email');
  await expect(page).toHaveURL(/\/sign-in\?intent=setup$/);
});

test('a reload resets the code step to email entry without sending another code', async ({
  page,
}) => {
  const address = randomUUID() + '@example.test';
  await page.goto('/sign-in');
  await expectRtlIcon(
    page.getByRole('button', { name: copy.signin.sendCode }),
    'paperPlaneRight',
    'matrix(-1, 0, 0, 1, 0, 0)',
  );
  await issue(page, address);
  let resendCount = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/request-code'))
      resendCount++;
  });
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(
    page.getByRole('textbox', { name: copy.signin.email }),
  ).toBeVisible();
  expect(resendCount).toBe(0);
});

test('cannot change the destination while a code verification is pending', async ({
  page,
}) => {
  const address = randomUUID() + '@example.test';
  await page.goto('/sign-in');
  await issue(page, address);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/onboarding/auth/verify-code', async (route) => {
    await pending;
    await route.fulfill({ status: 400, json: { success: false } });
  });
  await page.getByRole('textbox', { name: copy.signin.code }).fill('000000');
  const change = page.getByRole('button', { name: copy.signin.changeEmail });
  try {
    await page.getByRole('button', { name: copy.signin.submitCode }).click();
    await expect(change).toBeDisabled({ timeout: 1500 });
  } finally {
    release();
  }
  await expect(change).toBeEnabled();
});

test('blocked tab storage preserves choices and does not mask a successful save', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing browser origin');
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    });
  });
  const address = randomUUID() + '@example.test';
  await openSetup(page);
  await issue(page, address);
  await submitCode(page, baseURL, address);
  await expect(page.getByText(copy.otpToast)).toBeVisible();
});

test('Google callback saves a draft and OTP on a fresh browser loads it', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing browser origin');
  const origin = new URL(baseURL).origin;
  const address = email();
  await routeOAuth(context, origin, address);
  await openSetup(page);
  await page.getByRole('button', { name: copy.signin.google }).click();
  await expect(page).toHaveURL(origin + '/onboarding/complete?via=google');
  await expect(page.getByText(copy.googleToast)).toBeVisible();
  const chosen = page.getByRole('region', { name: 'اختيارات روزنامتك' });
  await expect(chosen).toContainText(copy.reminders.closingHeading);
  const snapshot = await chosen.innerText();

  const replay = await page.request.post(origin + '/api/onboarding/complete', {
    data: {},
    headers: { origin },
  });
  expect(replay.ok()).toBe(true);
  expect((await replay.json()).savedDraft).toBe(false);

  const second = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: { 'x-roznama-client-ip': '192.0.2.41' },
  });
  try {
    expect(await second.cookies()).toHaveLength(0);
    const secondPage = await second.newPage();
    await secondPage.goto('/');
    await secondPage
      .getByRole('banner')
      .getByRole('link', { name: 'تسجيل الدخول' })
      .click();
    await issue(secondPage, address);
    await submitCode(secondPage, origin, address);
    await expect(
      secondPage.getByRole('region', { name: 'اختيارات روزنامتك' }),
    ).toHaveText(snapshot, { useInnerText: true });
    await expect(secondPage.getByText(copy.otpToast)).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test('post-sign-in navigation emits no browser errors', async ({
  baseURL,
  context,
  page,
}) => {
  if (!baseURL) throw new Error('Missing browser origin');
  const origin = new URL(baseURL).origin;
  await routeOAuth(context, origin, email());
  await openSetup(page);
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.getByRole('button', { name: copy.signin.google }).click();
  await expect(page.getByText(copy.googleToast)).toBeVisible();
  for (let pass = 0; pass < 12; pass++) {
    for (const path of ['/', '/build', '/reminders', '/sign-in']) {
      await page.goto(path);
      await page.keyboard.press('Tab');
    }
  }
  expect(errors, 'errors during post-sign-in navigation').toEqual([]);
});

test('dismisses the first signed-in welcome on this device', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing browser origin');
  const origin = new URL(baseURL).origin;
  const address = email();
  await openSetup(page);
  await issue(page, address);
  await submitCode(page, origin, address);
  await page.getByRole('link', { name: 'افتح روزنامتي' }).click();

  const welcome = page.getByRole('region', {
    name: 'وش تقدر تسوي في روزنامتك؟',
  });
  await expect(welcome.getByRole('listitem')).toHaveCount(3);
  await expect(
    welcome.getByRole('link', { name: 'شوف مواعيدك' }),
  ).toHaveAttribute('href', '#calendar-content');
  await welcome.getByRole('link', { name: 'اضبط التذكيرات' }).click();
  await expect(
    page.getByRole('dialog', { name: 'طريقة التذكير' }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    welcome.getByRole('link', { name: 'اربط تقويمك' }),
  ).toHaveAttribute('href', '/settings?sheet=subscription');
  await welcome.getByRole('button', { name: 'إخفاء الترحيب' }).click();
  await expect(page.locator('#calendar-content')).toBeFocused();
  await expect(welcome).toHaveCount(0);
  await page.reload();
  await expect(welcome).toHaveCount(0);

  await page.goto('/settings');
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await expect(page).toHaveURL(origin + '/');
  await signInForCalendar(page, { baseURL: origin, email: address });
  await page.getByRole('link', { name: 'افتح روزنامتي' }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(welcome).toHaveCount(0);
});

test('changes the email and code focus, preserves Back and applies the OTP draft', async ({
  page,
  baseURL,
}, info) => {
  if (!baseURL) throw new Error('Missing browser origin');
  const origin = new URL(baseURL).origin;
  await openSetup(page);
  const initial = page.getByRole('textbox', { name: copy.signin.email });
  await expect(initial).toHaveAttribute('dir', 'ltr');
  await captureOnboarding(page, info, 'sign-in');
  const previous = email();
  const code = await issue(page, previous);
  await expect(page.getByText(previous, { exact: true })).toHaveAttribute(
    'dir',
    'ltr',
  );
  await expect(code).toHaveAttribute('dir', 'ltr');
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await captureOnboarding(page, info, 'code');
  await code.fill('12');
  await page.getByRole('button', { name: copy.signin.submitCode }).click();
  await expect(page.getByText(copy.signin.codeError)).toBeVisible();
  await expect(code).toBeFocused();
  await page.getByRole('button', { name: copy.signin.changeEmail }).click();
  await expect(initial).toBeFocused();
  await expect(initial).toHaveValue(previous);
  const address = email();
  await issue(page, address);
  await expect(code).toHaveValue('');
  await page.goBack();
  await expect(initial).toBeFocused();
  await page.goForward();
  await expect(code).toBeFocused();
  await submitCode(page, origin, address);
  await expect(page.getByText(copy.otpToast)).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'اختيارات روزنامتك' }),
  ).toBeVisible();
});

test('unverified Google returns without a session and keeps the staged choices', async ({
  page,
  context,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Missing browser origin');
  const origin = new URL(baseURL).origin;
  await routeOAuth(context, origin, email(), false);
  await openSetup(page);
  await page.getByRole('button', { name: copy.signin.google }).click();
  await expect(page).toHaveURL(origin + '/sign-in?status=error');
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  const cookies = await context.cookies();
  expect(cookies.some(({ name }) => name.includes('session_token'))).toBe(
    false,
  );
  expect(cookies.some(({ name }) => name === 'roznama-draft')).toBe(true);
});
