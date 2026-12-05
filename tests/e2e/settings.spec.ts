import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import deck from '../../planning/context/design/copy-deck.json';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { settingsCopy } from '../../src/modules/preferences/ui/settings-copy';
import { notificationCopy } from '../../src/modules/reminders/copy';
import {
  consultationSectors,
  gazetteCategories,
} from '../../src/modules/sources/taxonomy';
import { requiredFixture } from '../fixtures/calendar/seed';
import { detectSettings } from '../fixtures/settings/detector.mjs';
import {
  installationIsActive,
  simulatedInstallation,
  simulatePush,
  pushCalls,
  setPushPermission,
} from '../fixtures/reminders/browser';
import {
  blockExternalBrowserRequests,
  browserCalendarChoices,
  calendarPreferences,
  fixture,
  removeCalendarUser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';
import {
  expectBuilderChoiceContrast,
  expectSelectionContrast,
} from './choice-contrast';

// Route-based failure fixtures need direct browser requests.
test.use({ trace: 'off', serviceWorkers: 'block' });
let address: string;

test.beforeEach(() => {
  address = 't005-' + randomUUID() + '@example.test';
});
test.afterEach(async () => {
  await removeCalendarUser(address);
});

async function openSettings(
  page: Page,
  baseURL: string,
  choices = browserCalendarChoices(),
) {
  await signInForCalendar(page, { baseURL, email: address });
  await setCalendarChoices(address, choices);
  await page.goto('/calendar');
  await page
    .getByRole('link', { name: deck.calendar.settingsAria })
    .click({ timeout: 4000 });
  await expect(
    page.getByRole('heading', { name: deck.settings.title }),
  ).toBeVisible();
}

test('both choice states meet contrast requirements on /settings/build', async ({
  page,
  baseURL,
}, info) => {
  await openSettings(page, requiredFixture(baseURL), {
    ...defaultChoices(),
    gazette: { mode: 'all', ids: [] },
  });
  await page.goto('/settings/build');
  await expectBuilderChoiceContrast(page, info);
});

test('channel and theme choices show both states with AA contrast', async ({
  page,
  baseURL,
}) => {
  await openSettings(page, requiredFixture(baseURL));
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectSelectionContrast(
      page.locator('.theme-options label'),
      colorScheme,
    );
    await page
      .locator('.settings-row')
      .filter({ hasText: deck.settings.labels.channel })
      .getByRole('button')
      .click();
    await page.mouse.move(0, 0);
    await expectSelectionContrast(
      page.locator('.settings-channel'),
      colorScheme,
    );
    await page.keyboard.press('Escape');
  }
});

test('anchors_settings_to_calendar_header_and_disables_unavailable_push', async ({
  page,
  baseURL,
}) => {
  await simulatePush(page, { installed: false, allow: true, supported: false });
  await signInForCalendar(page, {
    baseURL: requiredFixture(baseURL),
    email: address,
  });
  await setCalendarChoices(address, browserCalendarChoices());
  await page.goto('/calendar');
  const header = page.locator('.onboarding-header');
  await expect(
    header.getByRole('img', { name: 'روزنامة الأنظمة' }),
  ).toBeVisible();
  const gear = header.getByRole('link', { name: deck.calendar.settingsAria });
  await expect(gear).toBeVisible();
  const frame = requiredFixture(await header.boundingBox());
  const link = requiredFixture(await gear.boundingBox());
  expect(link.x).toBeGreaterThanOrEqual(frame.x);
  expect(link.x + link.width).toBeLessThanOrEqual(frame.x + frame.width);
  await gear.click();
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.channel })
    .getByRole('button')
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', {
      name: deck.shared.channels.push,
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('button', { name: deck.shared.channels.off, exact: true }),
  ).toBeEnabled();
});

test('locks_both_editors_during_save_and_recovers_after_failure', async ({
  page,
  baseURL,
}) => {
  await openSettings(page, requiredFixture(baseURL));
  const endpoint = '**/api/settings/preferences';
  for (const path of ['/settings/build', '/settings/reminders']) {
    let respond: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      respond = resolve;
    });
    await page.route(endpoint, async (route) => {
      await waiting;
      await route.fulfill({ status: 503 });
    });
    try {
      await page.goto(path);
      const option = page
        .locator('.onboarding-content button[aria-pressed]')
        .first();
      await expect(option).toBeEnabled();
      await page.getByRole('button', { name: settingsCopy.save }).click();
      await expect(option).toBeDisabled();
    } finally {
      respond?.();
    }
    await expect(
      page.getByRole('alert').filter({ hasText: settingsCopy.saveError }),
    ).toBeVisible();
    await expect(
      page.locator('.onboarding-content button[aria-pressed]').first(),
    ).toBeEnabled();
    await page.unroute(endpoint);
  }
});

test('saves_shared_editors_and_reads_saved_state', async ({
  page,
  baseURL,
}) => {
  await openSettings(page, requiredFixture(baseURL));
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.events })
    .getByRole('link')
    .click();
  await expect(
    page.getByRole('heading', { name: deck.builder.editTitle }),
  ).toBeVisible();
  const effective = page.getByRole('button', {
    name: deck.builder.events.choices.effect,
    exact: true,
  });
  await expect(effective).toHaveAttribute('aria-pressed', 'true');
  await effective.click();
  await page.getByRole('link', { name: deck.shared.backAria }).click();
  expect((await calendarPreferences(address))?.choices.events).toContain(
    'effect',
  );
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.events })
    .getByRole('link')
    .click();
  await effective.click();
  await page.getByRole('button', { name: deck.builder.save }).click();
  await expect(page).toHaveURL(/\/settings$/);
  expect((await calendarPreferences(address))?.choices.events).not.toContain(
    'effect',
  );
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.reminders })
    .getByRole('link')
    .click();
  await expect(
    page.getByRole('heading', { name: deck.reminders.editTitle }),
  ).toBeVisible();
  await page
    .getByRole('button', {
      name: deck.shared.leadTimes.oneDayClosing,
      exact: true,
    })
    .click();
  await page.getByRole('button', { name: deck.reminders.save }).click();
  await expect(page.getByRole('status')).toHaveText(
    deck.settings.remindersSavedToast,
  );
  expect((await calendarPreferences(address))?.choices.close).toContain(1);
});

test('shows_the_builder_requirement_when_the_last_source_is_cleared', async ({
  page,
  baseURL,
}, info) => {
  const [category] = gazetteCategories;
  const [sector] = consultationSectors;
  await openSettings(page, requiredFixture(baseURL), {
    ...browserCalendarChoices(),
    gazette: { mode: 'selected', ids: [category.id] },
    consultation: { mode: 'selected', ids: [sector.id] },
  });
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.events })
    .getByRole('link')
    .click();

  const save = page.getByRole('button', { name: deck.builder.save });
  const message = page.getByText(deck.builder.required, { exact: true });
  const categoryButton = page.getByRole('button', {
    name: category.label,
    exact: true,
  });
  const sectorButton = page.getByRole('button', {
    name: sector.label,
    exact: true,
  });

  await sectorButton.click();
  await expect(save).toBeEnabled();
  await expect(message).toBeHidden();
  await categoryButton.click();
  await expect(save).toBeDisabled();
  await expect(message).toBeVisible();

  if (
    info.project.name === 'chromium-desktop' &&
    process.env.ROZNAMA_T005_ROUND2_SCREENSHOT
  ) {
    await message.scrollIntoViewIfNeeded();
    await page.screenshot({
      animations: 'disabled',
      path: process.env.ROZNAMA_T005_ROUND2_SCREENSHOT,
    });
  }

  await sectorButton.click();
  await expect(save).toBeEnabled();
  await expect(message).toBeHidden();
  await sectorButton.click();
  await expect(save).toBeDisabled();
  await expect(message).toBeVisible();
});

test('switches_channels_and_tests_the_active_installation', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  await simulatePush(page, { installed: true, allow: true });
  await openSettings(page, requiredFixture(baseURL));
  const channel = () =>
    page
      .locator('.settings-row')
      .filter({ hasText: deck.settings.labels.channel })
      .getByRole('button')
      .click();
  const pushTest = page.getByRole('button', { name: deck.settings.testPush });
  await expect(pushTest).toHaveCount(0);
  await channel();
  await page
    .getByRole('button', { name: deck.shared.channels.email, exact: true })
    .click();
  await expect
    .poll(async () => (await calendarPreferences(address))?.channel)
    .toBe('email');
  await channel();
  await page
    .getByRole('button', { name: deck.shared.channels.push, exact: true })
    .click();
  await expect(pushTest).toBeVisible();
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    let requests = 0;
    window.fetch = (input, init) => {
      if (input === '/api/notifications/test') {
        document.documentElement.dataset.testPushRequest =
          typeof init?.body === 'string' ? init.body : '';
        requests += 1;
        if (requests === 2) {
          return Promise.resolve(
            Response.json({ status: 'limited' }, { status: 429 }),
          );
        }
        return Promise.resolve(Response.json({ status: 'accepted' }));
      }
      return original(input, init);
    };
  });
  expect(
    await page.evaluate(() =>
      Boolean(localStorage.getItem('roznama:push-installation')),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('function');
  await pushTest.click();
  const submission = z.object({
    installationId: z.string().optional(),
    requestId: z.string().optional(),
  });
  const getSubmitted = async () =>
    submission.parse(
      JSON.parse(
        (await page.locator('html').getAttribute('data-test-push-request')) ??
          '{}',
      ),
    );
  await expect
    .poll(async () => (await getSubmitted()).requestId ?? '')
    .toMatch(/^[a-f0-9-]{36}$/);
  expect((await getSubmitted()).installationId).toBe(
    await page.evaluate(() =>
      localStorage.getItem('roznama:push-installation'),
    ),
  );
  await pushTest.click();
  await expect(page.getByText('جرّب مرة ثانية.', { exact: true })).toBeVisible();
  await expect(page.getByText(notificationCopy.denied)).toHaveCount(0);
  await channel();
  await page
    .getByRole('button', { name: deck.shared.channels.off, exact: true })
    .click();
  await expect(pushTest).toHaveCount(0);
  expect((await calendarPreferences(address))?.channel).toBe('off');
});

test('denied_push_keeps_other_channel_actions', async ({
  page,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'webkit');
  await simulatePush(page, { installed: true, allow: false });
  await openSettings(page, requiredFixture(baseURL));
  await page
    .locator('.settings-row')
    .filter({ hasText: deck.settings.labels.channel })
    .getByRole('button')
    .click();
  const push = page.getByRole('button', {
    name: deck.shared.channels.push,
    exact: true,
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(notificationCopy.beforePrompt)).toBeVisible();
  expect(await pushCalls(page)).toBe(0);
  await push.click();
  await expect(
    page.getByRole('dialog').getByText(notificationCopy.denied),
  ).toBeVisible();
  await expect(
    dialog.getByText(notificationCopy.permissionHelp.ios),
  ).toBeVisible();
  await expect(push).toBeDisabled();
  await expect(
    page.getByRole('button', { name: deck.shared.channels.email, exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: deck.shared.channels.off, exact: true }),
  ).toBeEnabled();
  await setPushPermission(page, 'granted');
  await expect(push).toBeEnabled();
  await expect(dialog.getByText(notificationCopy.denied)).toHaveCount(0);
  expect(await pushCalls(page)).toBe(1);
  await push.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(notificationCopy.enabled)).toBeVisible();
  expect(await pushCalls(page)).toBe(2);
});

test('shares_and_rotates_the_subscription', async ({ page, baseURL }) => {
  await page.route('https://calendar.google.com/**', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          if (document.documentElement.dataset.denyClipboard)
            return Promise.reject(new Error('Fixture clipboard denial'));
          document.documentElement.dataset.fixtureClipboard = text;
          return Promise.resolve();
        },
      },
    });
  });
  await openSettings(page, requiredFixture(baseURL));
  const open = page.getByRole('button', { name: deck.settings.subscribe });
  await open.click();
  const dialog = page.getByRole('dialog', { name: deck.subscription.title });
  const input = dialog.getByRole('textbox');
  const apple = dialog.getByRole('link', { name: deck.subscription.addApple });
  await expect(apple).toBeVisible();
  const original = (await apple.getAttribute('href')) ?? '';
  expect(/^webcal:\/\/.+\/cal\/.+\.ics$/.test(original)).toBe(true);
  const google = dialog.getByRole('link', { name: 'أضف لتقويم Google' });
  await expect(google).toBeVisible();
  const appleBox = requiredFixture(await apple.boundingBox());
  const googleBox = requiredFixture(await google.boundingBox());
  expect(appleBox.height).toBeCloseTo(googleBox.height, 0);
  expect(appleBox.width).toBeCloseTo(googleBox.width, 0);
  expect(googleBox.y).toBeGreaterThanOrEqual(appleBox.y + appleBox.height);
  const googlePrefix = 'https://calendar.google.com/calendar/r?cid=';
  expect(
    (await google.getAttribute('href')) ===
      googlePrefix + encodeURIComponent(original),
  ).toBe(true);
  await expect(google).toHaveAttribute('rel', 'noreferrer');
  const [googleRequest] = await Promise.all([
    page.waitForRequest((request) => request.url().startsWith(googlePrefix)),
    google.click(),
  ]);
  expect(await googleRequest.headerValue('referer')).toBeNull();
  const copy = dialog.getByRole('button', { name: deck.subscription.copy });
  await copy.click();
  await expect(dialog.getByRole('status')).toHaveText(
    deck.subscription.copiedToast,
  );
  expect(
    await page
      .locator('html')
      .evaluate((element) =>
        element.dataset.fixtureClipboard?.startsWith(location.origin + '/cal/'),
      ),
  ).toBe(true);
  await page.locator('html').evaluate((element) => {
    element.dataset.denyClipboard = 'true';
  });
  await copy.click();
  await expect(dialog.getByRole('status')).toHaveText(
    deck.subscription.selectedToast,
  );
  await expect(
    dialog.getByText(/من الكمبيوتر.*تقاويم أخرى.*\+.*من عنوان URL/u),
  ).toBeVisible();
  await expect(dialog.getByText(/خلال يوم تقريبًا/u)).toBeVisible();
  expect(
    await input.evaluate(
      (element: HTMLInputElement) =>
        element.value.startsWith(location.origin + '/cal/') &&
        element.selectionStart === 0 &&
        element.selectionEnd === element.value.length,
    ),
  ).toBe(true);
  await dialog.getByRole('button', { name: deck.subscription.rotate }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    deck.subscription.rotatedToast,
  );
  const rotated = (await apple.getAttribute('href')) ?? '';
  expect(Boolean(rotated && rotated !== original)).toBe(true);
  expect(
    (await google.getAttribute('href')) ===
      googlePrefix + encodeURIComponent(rotated),
  ).toBe(true);
  await dialog.getByRole('button', { name: deck.channel.close }).click();
  await open.click();
  await expect(apple).toBeVisible();
  expect((await apple.getAttribute('href')) === rotated).toBe(true);
});

test('recovers the current link after losing a committed rotation response', async ({
  page,
  baseURL,
}) => {
  await openSettings(page, requiredFixture(baseURL));
  await page.getByRole('button', { name: deck.settings.subscribe }).click();
  const dialog = page.getByRole('dialog', { name: deck.subscription.title });
  const apple = dialog.getByRole('link', { name: deck.subscription.addApple });
  await expect(apple).toBeVisible();
  const previous = await apple.getAttribute('href');

  let committed = false;
  await page.route(
    '**/api/settings/feed',
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      committed = response.ok();
      await response.dispose();
      await route.abort();
    },
    { times: 1 },
  );
  await dialog.getByRole('button', { name: deck.subscription.rotate }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(committed).toBe(true);
  await expect(apple).toBeVisible();
  const current = await apple.getAttribute('href');
  expect(Boolean(current && current !== previous)).toBe(true);
});

test('delete confirmation contrast and focus', async ({ page, baseURL }) => {
  await openSettings(page, requiredFixture(baseURL));
  const open = page.getByRole('button', { name: deck.settings.delete });
  const dialog = page.getByRole('dialog', { name: deck.deletion.dialogAria });
  const cancel = dialog.getByRole('button', { name: deck.deletion.cancel });
  const confirm = dialog.getByRole('button', { name: deck.deletion.confirm });
  for (const [colorScheme, background, foreground] of [
    ['light', 'rgb(164, 47, 57)', 'rgb(255, 255, 255)'],
    ['dark', 'rgb(255, 161, 167)', 'rgb(16, 24, 32)'],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await open.click();
    await expect(
      dialog.getByText(deck.deletion.body, { exact: true }),
    ).toBeVisible();
    await expect(cancel).toBeFocused();
    await expect(confirm).toHaveCSS('background-color', background);
    await expect(confirm).toHaveCSS('color', foreground);
    const ratios = await confirm.evaluate((button) => {
      function luminance(color: string) {
        const channels = (color.match(/\d+/g) ?? []).map((value) => {
          const channel = Number(value) / 255;
          return channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
        });
        const [red, green, blue] = channels;
        if (red === undefined || green === undefined || blue === undefined) {
          throw new Error('Expected an RGB color');
        }
        return red * 0.2126 + green * 0.7152 + blue * 0.0722;
      }
      function contrast(first: string, second: string) {
        const lightness = [luminance(first), luminance(second)];
        return (
          (Math.max(...lightness) + 0.05) / (Math.min(...lightness) + 0.05)
        );
      }
      const style = getComputedStyle(button);
      const surface = button.closest('dialog');
      if (!surface) throw new Error('Missing deletion dialog');
      return [
        contrast(style.color, style.backgroundColor),
        contrast(
          style.backgroundColor,
          getComputedStyle(surface).backgroundColor,
        ),
      ];
    });
    expect(ratios[0]).toBeGreaterThanOrEqual(4.5);
    expect(ratios[1]).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Shift+Tab');
    await expect(confirm).toBeFocused();
    await expect(confirm).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  }
});

test('cancels_and_confirms_account_deletion', async ({ page, baseURL }) => {
  await openSettings(page, requiredFixture(baseURL));
  const open = page.getByRole('button', { name: deck.settings.delete });
  await expect(open).toHaveCSS('text-decoration-line', 'underline');
  await expect(open).toHaveCSS('border-top-style', 'none');
  await open.click({ timeout: 4000 });
  const dialog = page.getByRole('dialog', { name: deck.deletion.dialogAria });
  await expect(
    dialog.getByRole('heading', { name: deck.deletion.title }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: deck.deletion.cancel }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calendarPreferences(address)).toBeTruthy();
  await expect(open).toBeFocused();
  const noticeKey = 'roznama:account-deleted';
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), noticeKey),
  ).toBeNull();

  await open.click();
  const confirm = dialog.getByRole('button', { name: deck.deletion.confirm });
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (input === '/api/settings/delete') {
        window.fetch = original;
        return Promise.resolve(
          Response.json({ code: 'unavailable' }, { status: 503 }),
        );
      }
      return original(input, init);
    };
  });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeEnabled();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), noticeKey),
  ).toBeNull();
  await confirm.click();
  await expect(page).toHaveURL(new URL('/', requiredFixture(baseURL)).href);
  const notice = page
    .getByRole('status')
    .filter({ hasText: deck.home.deletedToast });
  await expect(notice).toBeVisible();
  await page.reload();
  await expect(notice).toHaveCount(0);
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/sign-in$/);
});

const evidenceDirectory = '/tmp/roznama-t005-evidence';
const evidenceEnabled = process.env.ROZNAMA_T005_EVIDENCE === evidenceDirectory;

test('keeps the prototype settings group outlines in both themes', async ({
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  const directory = join(evidenceDirectory, 'fix3');
  const capture = process.env.ROZNAMA_T005_EVIDENCE === directory;
  if (capture) test.setTimeout(90_000);
  await openSettings(page, origin);
  const { width, height } = requiredFixture(page.viewportSize());
  const groups = page.locator('.settings-rows');
  await expect(groups).toHaveCount(2);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const group of await groups.all()) {
      await expect(group).toHaveCSS('border-width', '1px');
      await expect(group).toHaveCSS('border-style', 'solid');
      await expect(group).toHaveCSS('border-radius', '16px');
      const divider = group.locator('.settings-row').nth(1);
      const line = await divider.evaluate(
        (row) => getComputedStyle(row).borderTopColor,
      );
      await expect(group).toHaveCSS('border-color', line);
    }
    if (capture) {
      await page.screenshot({
        path: join(directory, `settings-${String(width)}-${colorScheme}.png`),
        animations: 'disabled',
        scale: 'css',
        mask: [page.locator('.settings-account')],
      });
    }
  }
  if (capture) {
    const cookies = (await page.context().cookies(origin))
      .map(({ name, value }) => name + '=' + value)
      .join('; ');
    await detectSettings({
      origin,
      cookies,
      directory,
      viewport: `${String(width)}x${String(height)}`,
      only: 'settings',
    });
  }
});

test('captures_rtl_settings_states', async ({ page, baseURL }, info) => {
  test.skip(!evidenceEnabled);
  test.setTimeout(150_000);
  await openSettings(page, requiredFixture(baseURL));
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.settings-account')).toHaveAttribute('dir', 'ltr');
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
  const capture = async (state: string) => {
    const path = join(
      evidenceDirectory,
      state + '-' + info.project.name + '.png',
    );
    await page.screenshot({
      path,
      animations: 'disabled',
      mask: [
        page.locator('.settings-account'),
        page.locator('.settings-feed-url'),
      ],
      maskColor: '#7c8982',
    });
    await access(path);
  };
  expect(await fits()).toBe(true);
  await capture('settings');

  const subscription = page.getByRole('button', {
    name: deck.settings.subscribe,
  });
  await subscription.click();
  const share = page.getByRole('dialog', { name: deck.subscription.title });
  await expect(
    share.getByRole('link', { name: deck.subscription.addApple }),
  ).toBeVisible();
  expect(await fits()).toBe(true);
  await capture('subscription');
  if (info.project.name === 'chromium-desktop')
    await page.keyboard.press('Escape');
  else await share.getByRole('button', { name: deck.channel.close }).click();
  await expect(subscription).toBeFocused();

  const deleteEntry = page.getByRole('button', { name: deck.settings.delete });
  await deleteEntry.click();
  const confirm = page.getByRole('dialog', { name: deck.deletion.dialogAria });
  await expect(
    confirm.getByRole('heading', { name: deck.deletion.title }),
  ).toBeVisible();
  expect(await fits()).toBe(true);
  await capture('deletion');
  await confirm.getByRole('button', { name: deck.deletion.cancel }).click();
  await expect(deleteEntry).toBeFocused();
  const cookies = (await page.context().cookies(baseURL))
    .map(({ name, value }) => name + '=' + value)
    .join('; ');
  const viewport = requiredFixture(page.viewportSize());
  await detectSettings({
    origin: requiredFixture(baseURL),
    cookies,
    directory: evidenceDirectory,
    viewport: String(viewport.width) + 'x' + String(viewport.height),
  });
});

test('checks_standalone_feed_log_canary', async ({ page, baseURL }, info) => {
  test.skip(!evidenceEnabled || info.project.name !== 'chromium-desktop');
  await openSettings(page, requiredFixture(baseURL));
  const makeLink = (action: 'open' | 'rotate') =>
    page.evaluate(async (value) => {
      const response = await fetch('/api/settings/feed', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: value }),
      });
      if (!response.ok) throw new Error('Fixture feed setup failed');
      const payload: unknown = await response.json();
      if (
        !payload ||
        typeof payload !== 'object' ||
        !('copyUrl' in payload) ||
        typeof payload.copyUrl !== 'string'
      ) {
        throw new Error('Invalid fixture feed response');
      }
      return payload.copyUrl;
    }, action);
  const old = await makeLink('open');
  const malformed = new URL(
    '/cal/standalone-log-canary.ics',
    requiredFixture(baseURL),
  ).href;
  const read = async (link: string) => {
    try {
      const response = await fetch(link);
      await response.body?.cancel();
      return response.status;
    } catch {
      throw new Error('Fixture feed request failed');
    }
  };
  expect(await read(old)).toBe(200);
  expect(await read(malformed)).toBe(404);
  const current = await makeLink('rotate');
  expect(await read(current)).toBe(200);
  expect(await read(old)).toBe(404);
  const result = await fixture(requiredFixture(baseURL), '/t005/feed-log', {
    paths: [old, current, malformed].map((link) => new URL(link).pathname),
  });
  expect(result).toEqual({ clean: true });
});

test('settings edit names', async ({ page, baseURL }) => {
  await openSettings(page, requiredFixture(baseURL));
  const copy = deck.settings;
  for (const [label, path] of [
    [copy.classification.uq, '/settings/build'],
    [copy.classification.is, '/settings/build'],
    [copy.labels.events, '/settings/build'],
    [copy.labels.reminders, '/settings/reminders'],
  ] as const) {
    const edit = page.getByRole('link', {
      name: `${copy.edit} ${label}`,
      exact: true,
    });
    await expect(edit).toHaveCount(1);
    await edit.click();
    await expect(page).toHaveURL(new URL(path, requiredFixture(baseURL)).href);
    await page.goto('/settings');
  }
  await page
    .getByRole('button', {
      name: `${copy.edit} ${copy.labels.channel}`,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('dialog', { name: deck.channel.title }),
  ).toBeVisible();
});

test('signs out only the current device under a no-referrer policy', async ({
  page,
  browser,
  baseURL,
  browserName,
}) => {
  const origin = requiredFixture(baseURL);
  if (browserName === 'webkit') {
    await page.setViewportSize({ width: 320, height: 568 });
  }
  await openSettings(page, origin);
  await page.route(origin + '/settings', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'referrer-policy': 'no-referrer' },
    });
  });
  const settingsDocument = requiredFixture(await page.reload());
  await page.unroute(origin + '/settings');
  expect(settingsDocument.headers()['referrer-policy']).toBe('no-referrer');
  const currentInstallation = await simulatedInstallation(address);
  const otherInstallation = await simulatedInstallation(address);
  if (browserName === 'chromium') {
    await page.context().addCookies([
      {
        name: 'roznama-push-installation',
        value: currentInstallation,
        url: origin,
      },
    ]);
  } else {
    await page.evaluate((id) => {
      localStorage.setItem('roznama:push-installation', id);
    }, currentInstallation);
  }
  const cookieJar = await page.context().cookies(origin);
  const other = await browser.newPage({ baseURL: origin });
  try {
    await blockExternalBrowserRequests(other.context(), origin);
    await signInForCalendar(other, { baseURL: origin, email: address });
    await other.goto('/settings');
    await expect(
      other.getByRole('heading', { name: deck.settings.title }),
    ).toBeVisible();
    const signOut = page.getByRole('button', {
      name: deck.settings.signOut,
      exact: true,
    });
    await expect(signOut).toBeVisible();
    if (browserName === 'webkit') {
      await signOut.evaluate((button) => {
        button.scrollIntoView({ block: 'end' });
      });
      await expect(signOut).toBeInViewport({ ratio: 0.99 });
      const button = requiredFixture(await signOut.boundingBox());
      const footer = requiredFixture(
        await page.locator('.onboarding-actions').boundingBox(),
      );
      expect(button.y + button.height).toBeLessThanOrEqual(footer.y);
    }
    const endpoint = '/api/auth/sign-out';
    expect(
      (await page.request.get(endpoint, { maxRedirects: 0 })).status(),
    ).toBe(404);
    const rejectedOrigins: Record<string, string>[] = [
      {},
      { origin: 'null' },
      { origin: 'https://invalid.example' },
    ];
    for (const headers of rejectedOrigins) {
      expect(
        (
          await page.request.post(endpoint, { headers, maxRedirects: 0 })
        ).status(),
      ).toBe(403);
    }
    expect(await installationIsActive(currentInstallation)).toBe(true);
    const response = page.waitForResponse(
      (value) =>
        new URL(value.url()).pathname === endpoint &&
        value.request().method() === 'POST',
    );
    await signOut.click();
    const signedOut = await response;
    expect(
      signedOut.status(),
      signedOut.status() === 403 ? await signedOut.text() : undefined,
    ).toBe(303);
    expect(await signedOut.request().headerValue('origin')).toBe(origin);
    expect(signedOut.headers().location).toBe('/');
    await expect(page).toHaveURL(origin + '/');
    expect(await installationIsActive(currentInstallation)).toBe(false);
    expect(await installationIsActive(otherInstallation)).toBe(true);
    await expect(
      page.getByRole('heading', { name: deck.home.title }),
    ).toBeVisible();
    expect(
      (await page.context().cookies(origin)).filter(({ name }) =>
        name.endsWith('better-auth.session_token'),
      ),
    ).toHaveLength(0);
    for (const path of ['/calendar', '/settings']) {
      await page.goto(path);
      await expect(page).toHaveURL(origin + '/sign-in');
    }
    await page.context().addCookies(cookieJar);
    await page.goto('/calendar');
    await expect(page).toHaveURL(origin + '/sign-in');
    await other.goto('/');
    await expect(other).toHaveURL(origin + '/calendar');
  } finally {
    await other.close();
  }
});

test('keeps Settings open and allows retry when sign-out fails', async ({
  page,
  baseURL,
}) => {
  const origin = requiredFixture(baseURL);
  await openSettings(page, origin);
  const endpoint = origin + '/api/auth/sign-out';
  const release = Promise.withResolvers<undefined>();
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.fulfill({ status: 403, json: { error: 'auth_failed' } });
  });
  const signOut = page.getByRole('button', {
    name: deck.settings.signOut,
    exact: true,
  });
  const submitted = page.waitForRequest(endpoint);
  const click = signOut.click();
  try {
    expect((await submitted).isNavigationRequest()).toBe(false);
    await expect(signOut).toBeDisabled();
  } finally {
    release.resolve(undefined);
    await click;
  }
  await expect(
    page.getByRole('alert').filter({ hasText: deck.settings.signOutFailed }),
  ).toBeVisible();
  await expect(page).toHaveURL(origin + '/settings');
  await expect(signOut).toBeEnabled();

  await page.unroute(endpoint);
  await page.route(origin + '/', (route) =>
    route.fulfill({ status: 503, body: 'unavailable' }),
  );
  const retried = page.waitForRequest(
    (value) => value.url() === endpoint && value.method() === 'POST',
  );
  await signOut.click();
  await retried;
  await expect(page).toHaveURL(origin + '/');
  await expect(page.getByText('unavailable')).toBeVisible();
  expect(
    (await page.context().cookies(origin)).filter(({ name }) =>
      name.endsWith('better-auth.session_token'),
    ),
  ).toHaveLength(0);
});
