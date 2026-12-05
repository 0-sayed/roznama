import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { eventHref } from '../../src/modules/calendar/event-link';
import { setupCopy, notificationCopy } from '../../src/modules/reminders/copy';
import { requiredFixture } from '../fixtures/calendar/seed';
import {
  pushCalls,
  setPushPermission,
  simulatePush,
  simulatedAcceptance,
  simulatedInstallation,
  workerRegistrations,
} from '../fixtures/reminders/browser';
import { detectNotifications } from '../fixtures/reminders/detector.mjs';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  calendarPreferences,
  removeCalendarUser,
  seedCalendarBrowser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';

const storageKey = 'roznama:push-installation';
const settingsNote = 'تقدر تغيّر طريقة التذكير من الإعدادات متى ما بغيت.';

for (const scenario of [
  {
    name: 'desktop tab',
    project: 'chromium',
    installed: false,
    offered: true,
    recovery: 'desktop',
  },
  {
    name: 'Android tab',
    project: 'chromium',
    device: 'android',
    installed: false,
    offered: true,
    recovery: 'android',
  },
  {
    name: 'iPadOS tab',
    project: 'webkit',
    device: 'ipad',
    installed: false,
    offered: false,
  },
  {
    name: 'installed iPadOS',
    project: 'webkit',
    device: 'ipad',
    installed: true,
    offered: true,
  },
  {
    name: 'missing PushManager',
    project: 'chromium',
    installed: false,
    supported: false,
    offered: false,
  },
] as const) {
  test(`${scenario.name} registers the worker and gates push on capabilities`, async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.skip(browserName !== scenario.project);
    const origin = requiredFixture(baseURL);
    const email = randomUUID() + '@example.test';
    await blockExternalBrowserRequests(page.context(), origin);
    try {
      const recovery = 'recovery' in scenario ? scenario.recovery : undefined;
      await simulatePush(page, { ...scenario, allow: !recovery });
      await page.goto('/');
      await expect.poll(() => workerRegistrations(page)).toEqual(['/sw.js']);
      await signInForCalendar(page, { baseURL: origin, email });
      await expect(
        page.getByRole('heading', { name: setupCopy.title }),
      ).toBeVisible();
      const action = page.getByRole('button', { name: setupCopy.enable });
      expect(await pushCalls(page)).toBe(0);
      if (scenario.offered) {
        await expect(
          page.getByText(notificationCopy.beforePrompt),
        ).toBeVisible();
        if (recovery) {
          await action.click();
          await expect(
            page.getByText(notificationCopy.permissionHelp[recovery]),
          ).toBeVisible();
          await expect(action).toHaveCount(0);
          await expect(
            page.getByRole('button', { name: setupCopy.email }),
          ).toBeVisible();
          await setPushPermission(page, 'granted');
          await expect(action).toBeVisible();
          expect(await pushCalls(page)).toBe(1);
        }
        await action.click();
        await expect(page.getByText(notificationCopy.enabled)).toBeVisible();
        expect(await pushCalls(page)).toBe(recovery ? 2 : 1);
        expect((await calendarPreferences(email))?.channel).toBe('push');
      } else {
        await expect(action).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: setupCopy.email }),
        ).toBeVisible();
      }
    } finally {
      await removeCalendarUser(email);
    }
  });
}
async function capture(page: Page, name: string) {
  if (process.env.ROZNAMA_T004_EVIDENCE === '/tmp/roznama-t004-evidence') {
    await page.screenshot({
      path: join(process.env.ROZNAMA_T004_EVIDENCE, name + '.png'),
      fullPage: true,
    });
  }
}

test('iPhone WebKit prompts after an installed tap and saves the installation', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await simulatePush(page, { installed: true, allow: true });
    await signInForCalendar(page, { baseURL: origin, email });
    await expect(
      page.getByRole('heading', { name: setupCopy.title }),
    ).toBeVisible();
    const push = page.getByRole('button', { name: setupCopy.enable });
    await expect(push).toBeVisible();
    await expect
      .soft(page.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    expect(await pushCalls(page)).toBe(0);
    await push.focus();
    await push.press('Enter');
    await expect(page.getByText(notificationCopy.enabled)).toBeVisible();
    expect(await page.context().cookies(origin)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: origin.startsWith('https:')
            ? '__Host-roznama-push-installation'
            : 'roznama-push-installation',
          httpOnly: true,
        }),
      ]),
    );
    expect(await pushCalls(page)).toBe(1);
    expect((await calendarPreferences(email))?.channel).toBe('push');
    await expect.soft(push).toHaveCount(0);
    await expect
      .soft(page.getByRole('button', { name: setupCopy.email }))
      .toHaveCount(0);
    await expect
      .soft(page.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    const open = page.getByRole('link', { name: setupCopy.open });
    await expect.soft(open).toBeFocused();
    await capture(page, 'setup-allow-390');
    await open.click();
    await expect(page).toHaveURL(origin + '/calendar');
  } finally {
    await removeCalendarUser(email);
  }
});

test('iPhone Safari tab and denied permission leave email and calendar entry', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  const deniedEmail = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await simulatePush(page, { installed: false, allow: false });
    await signInForCalendar(page, { baseURL: origin, email });
    await expect(
      page.getByRole('region', { name: 'ثبّت التطبيق' }),
    ).toBeVisible();
    await expect
      .soft(page.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    await expect(
      page.getByRole('button', { name: setupCopy.enable }),
    ).toHaveCount(0);
    await capture(page, 'setup-tab-390');
    await page.getByRole('link', { name: setupCopy.open }).click();
    await expect(page).toHaveURL(origin + '/calendar');
    expect(await pushCalls(page)).toBe(0);
    expect((await calendarPreferences(email))?.channel).toBe('off');
    const denied = await page.context().newPage();
    // The installed simulation applies only to this page.
    await simulatePush(denied, { installed: true, allow: false });
    await signInForCalendar(denied, { baseURL: origin, email: deniedEmail });
    const allow = denied.getByRole('button', { name: setupCopy.enable });
    await allow.click();
    expect(await pushCalls(denied)).toBe(1);
    await expect(denied.getByText(notificationCopy.denied)).toBeVisible();
    await expect(
      denied.getByText(notificationCopy.permissionHelp.ios),
    ).toBeVisible();
    await expect
      .soft(denied.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    await capture(denied, 'setup-denied-390');
    const emailAction = denied.getByRole('button', { name: setupCopy.email });
    await emailAction.focus();
    await emailAction.press('Enter');
    await expect(denied.getByText(setupCopy.emailToast)).toBeVisible();
    expect((await calendarPreferences(deniedEmail))?.channel).toBe('email');
    await expect.soft(allow).toHaveCount(0);
    await expect.soft(emailAction).toHaveCount(0);
    await expect
      .soft(denied.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    const open = denied.getByRole('link', { name: setupCopy.open });
    await expect.soft(open).toBeFocused();
    await open.click();
    await expect(denied).toHaveURL(origin + '/calendar');
    await denied.close();
  } finally {
    await removeCalendarUser(deniedEmail);
    await removeCalendarUser(email);
  }
});

test('choosing email hides both available channel actions', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await simulatePush(page, { installed: true, allow: true });
    await signInForCalendar(page, { baseURL: origin, email });
    const push = page.getByRole('button', { name: setupCopy.enable });
    const emailAction = page.getByRole('button', { name: setupCopy.email });
    await expect(push).toBeVisible();
    await emailAction.focus();
    await emailAction.press('Enter');
    await expect(page.getByText(setupCopy.emailToast)).toBeVisible();
    await expect.soft(push).toHaveCount(0);
    await expect.soft(emailAction).toHaveCount(0);
    await expect
      .soft(page.getByText(settingsNote, { exact: true }))
      .toBeVisible();
    await expect
      .soft(page.getByRole('link', { name: setupCopy.open }))
      .toBeFocused();
    expect(await pushCalls(page)).toBe(0);
    expect((await calendarPreferences(email))?.channel).toBe('email');
    await capture(page, 'setup-email-390');
    await page.reload();
    await expect(push).toBeVisible();
    expect(await pushCalls(page)).toBe(0);
  } finally {
    await removeCalendarUser(email);
  }
});

test('RTL setup and same-target foreground notification evidence', async ({
  page,
  baseURL,
  browserName,
}) => {
  const origin = requiredFixture(baseURL);
  const detect =
    browserName === 'chromium' && process.env.ROZNAMA_T004_DETECT === '1';
  if (detect) test.setTimeout(90_000);
  const email = randomUUID() + '@example.test';
  const width = browserName === 'webkit' ? 390 : 1440;
  await blockExternalBrowserRequests(page.context(), origin);
  const fixture = await seedCalendarBrowser('populated');
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    await expect(
      page.getByRole('heading', { name: setupCopy.title }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText(setupCopy.lead, { exact: true })).toBeVisible();
    await expect(page.getByText(settingsNote, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await capture(page, `setup-${width.toString()}`);
    await setCalendarChoices(email, browserCalendarChoices());
    const installation = await simulatedInstallation(email);
    const event = requiredFixture(fixture.records.sameDayClose);
    await page.evaluate(
      ({ storageKey, installation }) => {
        localStorage.setItem(storageKey, installation);
      },
      { storageKey, installation },
    );
    await page.clock.install();
    const first = page.waitForResponse(
      (response) =>
        response.url().includes('/api/notifications/foreground') &&
        response.ok(),
    );
    await page.getByRole('link', { name: setupCopy.open }).click();
    await first;
    await simulatedAcceptance(installation, event.id);
    await page.clock.fastForward(15_001);
    const banner = page.getByRole('link', {
      name: 'تغيّر الموعد: موعد استطلاع تجريبي',
    });
    await expect(banner).toHaveAttribute('href', eventHref(event.id));
    await capture(page, `foreground-${width.toString()}`);
    await banner.focus();
    await expect(banner).toBeFocused();
    await banner.press('Enter');
    await expect(page).toHaveURL(origin + eventHref(event.id));
    if (detect) {
      const cookies = (await page.context().cookies(origin))
        .map(({ name, value }) => `${name}=${value}`)
        .join('; ');
      await detectNotifications({
        origin,
        cookies,
        installation,
        directory: '/tmp/roznama-t004-evidence',
        accept: () => simulatedAcceptance(installation, event.id),
      });
    }
  } finally {
    await removeCalendarUser(email);
    await fixture.cleanup();
  }
});

test('setup reading order', async ({ page, baseURL }) => {
  const origin = requiredFixture(baseURL);
  const email = randomUUID() + '@example.test';
  await blockExternalBrowserRequests(page.context(), origin);
  try {
    await signInForCalendar(page, { baseURL: origin, email });
    const setup = page.getByRole('region', { name: setupCopy.sectionLabel });
    const heading = page.getByRole('heading', { name: 'اختيارات روزنامتك' });
    await expect(setup.getByText(setupCopy.lead)).toBeVisible();
    await expect(
      setup.getByRole('region', { name: 'ثبّت التطبيق' }),
    ).toBeVisible();
    await expect(
      setup.getByRole('link', { name: setupCopy.open }),
    ).toBeVisible();
    await expect(
      setup.getByRole('button', { name: setupCopy.email }),
    ).toBeVisible();
    const beforeRecap = await setup.evaluate((region) => {
      const recap = [...document.querySelectorAll('h2')].find(
        (item) => item.textContent === 'اختيارات روزنامتك',
      );
      return (
        !!recap &&
        !!(
          region.compareDocumentPosition(recap) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
      );
    });
    expect(beforeRecap).toBe(true);
    await expect(
      page
        .getByRole('region', { name: 'اختيارات روزنامتك' })
        .getByRole('heading'),
    ).toHaveText((await heading.textContent()) ?? '');
  } finally {
    await removeCalendarUser(email);
  }
});
