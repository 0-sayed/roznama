import { eventTypes } from '../../src/modules/preferences/choices';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { onboardingCopy as copy } from '../../src/modules/preferences/onboarding-copy';
import { landingCopy } from '../../src/modules/landing/copy';
import { captureOnboarding } from './onboarding-evidence';
import {
  expectBuilderChoiceContrast,
  expectSelectionContrast,
  setDeviceTheme,
} from './choice-contrast';
import { expectRtlIcon } from './rtl-icons';

test('choice states and focus meet contrast requirements on /build', async ({
  page,
}, info) => {
  await page.goto('/build');
  await expectBuilderChoiceContrast(page, info);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`reminder chips show both selection states in ${scheme}`, async ({
    page,
    baseURL,
  }) => {
    await setDeviceTheme(page, scheme, baseURL);
    await page.goto('/reminders');
    const chips = page.locator('.onboarding-chip');
    await expectSelectionContrast(chips, scheme, true);
    const chip = chips.first();
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await chip.focus();
    await expect(chip).toHaveCSS('outline-style', 'solid');
    await chip.press('Space');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip.locator('svg')).toBeVisible();
  });
}

async function activateWithKeyboard(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let tabs = 0; tabs < 50; tabs++) {
    if (await target.evaluate((node) => node === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
}

test('reaches sign-in from home using only the keyboard', async ({ page }) => {
  await page.goto('/');
  await activateWithKeyboard(
    page,
    page.locator('.landing-hero').getByRole('link', { name: copy.home.start }),
  );
  await expect(
    page.getByRole('heading', { name: copy.builder.title }),
  ).toBeVisible();
  await expect(
    page
      .locator('.onboarding-header')
      .getByRole('img', { name: 'روزنامة الأنظمة السعودية' }),
  ).toBeVisible();
  await activateWithKeyboard(
    page,
    page.getByRole('button', { name: copy.builder.next }),
  );
  await expect(
    page.getByRole('heading', { name: copy.reminders.title }),
  ).toBeVisible();
  await activateWithKeyboard(
    page,
    page.getByRole('button', { name: copy.reminders.next }),
  );
  await expect(
    page.getByRole('heading', { name: copy.signin.title }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\?intent=setup$/);
});

test('the right-facing builder back icon keeps its keyboard destination', async ({
  page,
}) => {
  await page.goto('/build');
  const back = page.getByRole('link', { name: copy.backAria });
  await expect(back).toHaveAttribute('href', '/');
  await expectRtlIcon(back, 'caretRight');
  await activateWithKeyboard(page, back);
  await expect(
    page.getByRole('heading', { name: copy.home.title }),
  ).toBeVisible();
});

test('builds anonymous choices and opens every approved help sheet', async ({
  page,
  context,
}, info) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: copy.home.title }),
  ).toBeVisible();
  await expect(page.getByText(landingCopy.hero.lead)).toBeVisible();
  const install = page
    .locator('details')
    .filter({ hasText: 'كيف أثبّت روزنامة الأنظمة؟' });
  await expect(install.locator('summary')).toBeVisible();
  await expect(install.locator('ol')).toBeHidden();
  await expect(
    page.getByRole('banner').getByRole('link', { name: 'تسجيل الدخول' }),
  ).toHaveAttribute('href', '/sign-in');
  expect(
    (await context.cookies()).some(({ name }) => name === 'roznama-draft'),
  ).toBe(false);
  await captureOnboarding(page, info, 'home');
  await page
    .locator('.landing-hero')
    .getByRole('link', { name: copy.home.start })
    .click();

  const gazette = page.getByRole('region', {
    name: copy.builder.gazette.heading,
  });
  const sectors = page.getByRole('region', {
    name: copy.builder.consultations.heading,
  });
  const eventChoices = page.getByRole('region', {
    name: copy.builder.events.heading,
  });
  await expect(gazette.locator('button[aria-pressed]')).toHaveCount(6);
  await expect(sectors.locator('button[aria-pressed]')).toHaveCount(6);
  await expect(
    gazette.getByRole('button', { name: 'لوائح وأنظمة', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    sectors.getByRole('button', { name: 'الصحة', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(eventChoices.locator('button[aria-pressed=true]')).toHaveCount(
    4,
  );
  await captureOnboarding(page, info, 'builder');

  await expectRtlIcon(
    gazette.getByRole('button', { name: copy.builder.gazette.helpAria }),
    'question',
  );
  const more = gazette.getByRole('button', { name: 'عرض الكل (10)' });
  await expectRtlIcon(more, 'caretDown');
  await more.click();
  const less = gazette.getByRole('button', { name: copy.builder.collapse });
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  await expectRtlIcon(less, 'caretUp');
  await sectors.getByRole('button', { name: 'عرض الكل (19)' }).click();
  await expect(gazette.locator('button[aria-pressed]')).toHaveCount(11);
  await expect(sectors.locator('button[aria-pressed]')).toHaveCount(20);
  await expect(
    sectors.getByRole('button', { name: 'الشؤون الخارجية' }),
  ).toBeVisible();
  for (const [key, help] of Object.entries(copy.terms.entries)) {
    const event = eventTypes.find((name) => name === key);
    const label =
      key === 'uq'
        ? copy.builder.gazette.helpAria
        : key === 'is'
          ? copy.builder.consultations.helpAria
          : event
            ? copy.builder.events.helpLink.replace(
                '{eventLabel}',
                copy.builder.events.choices[event],
              )
            : copy.builder.categoryHelpAria.replace('{category}', key);
    const trigger = page.getByRole('button', { name: label, exact: true });
    const minimum = test.info().project.name === 'iphone-webkit' ? 44 : 24;
    const geometry = await trigger.evaluate((element) => {
      const help = element.getBoundingClientRect();
      const option = element
        .closest('.onboarding-option-row')
        ?.querySelector('button[aria-pressed]')
        ?.getBoundingClientRect();
      return {
        width: help.width,
        height: help.height,
        overlap:
          !!option && help.left < option.right && help.right > option.left,
      };
    });
    expect(geometry.width).toBeGreaterThanOrEqual(minimum);
    expect(geometry.height).toBeGreaterThanOrEqual(minimum);
    expect(geometry.overlap).toBe(false);
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: help.title });
    await expect(dialog.getByText(help.body, { exact: true })).toBeVisible();
    const dismiss = dialog.getByRole('button', { name: copy.terms.dismiss });
    if (key === 'uq') await captureOnboarding(page, info, 'help');
    await page.keyboard.press('Tab');
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dismiss.click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  const allUq = gazette.getByRole('button', {
    name: copy.builder.all,
    exact: true,
  });
  await allUq.click();
  await expect(allUq).toHaveAttribute('aria-pressed', 'true');
  await expect(gazette.locator('button[aria-pressed=true]')).toHaveCount(1);
  await gazette
    .getByRole('button', { name: 'لوائح وأنظمة', exact: true })
    .click();
  await expect(allUq).toHaveAttribute('aria-pressed', 'false');

  const next = page
    .getByRole('link', { name: copy.builder.next })
    .or(page.getByRole('button', { name: copy.builder.next }));
  for (let count = 0; count < 4; count++) {
    // The collection changes after every press. Always remove the first remaining value.
    await eventChoices.locator('button[aria-pressed=true]').first().click();
  }
  await expect(next).toBeDisabled();
  await eventChoices.locator('button[aria-pressed=false]').first().click();
  await expect(next).toBeEnabled();
  for (const group of [gazette, sectors]) {
    const all = group.getByRole('button', {
      name: copy.builder.all,
      exact: true,
    });
    await all.click();
    await all.click();
    await group.getByRole('button', { name: copy.builder.collapse }).click();
    await expect(group.locator('button[aria-pressed]')).toHaveCount(6);
  }
  await expect(next).toBeDisabled();
  await sectors
    .getByRole('button', { name: copy.builder.all, exact: true })
    .click();
  await next.click();

  const effect = page.getByRole('region', {
    name: copy.reminders.effectHeading,
  });
  const close = page.getByRole('region', {
    name: copy.reminders.closingHeading,
  });
  await expect(effect.locator('button[aria-pressed=true]')).toHaveCount(1);
  await expect(close.locator('button[aria-pressed=true]')).toHaveCount(1);
  await captureOnboarding(page, info, 'reminders');
  await effect.locator('button[aria-pressed=false]').first().click();
  await close.locator('button[aria-pressed=true]').click();
  await page.goBack();
  await expect(
    sectors.getByRole('button', { name: copy.builder.all, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await page.reload();
  await expect(effect.locator('button[aria-pressed=true]')).toHaveCount(2);
  await expect(close.locator('button[aria-pressed=true]')).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
