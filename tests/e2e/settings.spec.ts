import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import deck from '../../planning/context/design/copy-deck.json';
import { settingsCopy } from '../../src/modules/preferences/ui/settings-copy';
import { notificationCopy } from '../../src/modules/reminders/copy';
import {
  consultationSectors,
  gazetteCategories,
} from '../../src/modules/sources/taxonomy';
import { requiredFixture } from '../fixtures/calendar/seed';
import { detectSettings } from '../fixtures/settings/detector.mjs';
import { simulatePush } from '../fixtures/reminders/browser';
import {
  browserCalendarChoices,
  calendarPreferences,
  fixture,
  removeCalendarUser,
  setCalendarChoices,
  signInForCalendar,
} from './calendar-fixtures';

test.use({ trace: 'off' });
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

test('anchors_settings_to_calendar_header_and_disables_unavailable_push', async ({
  page,
  baseURL,
}) => {
  await signInForCalendar(page, {
    baseURL: requiredFixture(baseURL),
    email: address,
  });
  await setCalendarChoices(address, browserCalendarChoices());
  await page.goto('/calendar');
  const header = page.locator('.onboarding-header');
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
  await page
    .getByRole('button', { name: deck.shared.channels.push, exact: true })
    .click();
  await expect(
    page.getByRole('dialog').getByText(notificationCopy.denied),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: deck.shared.channels.email, exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: deck.shared.channels.off, exact: true }),
  ).toBeEnabled();
});

test('shares_and_rotates_the_subscription', async ({ page, baseURL }) => {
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
  const rotated = await apple.getAttribute('href');
  expect(Boolean(rotated && rotated !== original)).toBe(true);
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
  await confirm.click();
  await expect(page).toHaveURL(new URL('/', requiredFixture(baseURL)).href);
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
