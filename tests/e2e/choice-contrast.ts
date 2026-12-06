import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

interface ChoiceBorderMeasurement {
  row: 'ordinary' | 'select-all';
  border: string;
  background: string;
  borderWidth: number;
  borderStyle: string;
  ratio: number;
}

function luminance(color: string) {
  const channels = color.match(/[\d.]+/g)?.map(Number) ?? [];
  const scale = color.startsWith('color(srgb ') ? 1 : 255;
  const [red, green, blue] = channels.map((value) => {
    const channel = value / scale;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  if (red === undefined || green === undefined || blue === undefined) {
    throw new Error('Expected an RGB color');
  }
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

export function contrastRatio(foreground: string, background: string) {
  const levels = [luminance(foreground), luminance(background)];
  return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
}

export async function expectSelectionContrast(
  controls: Locator,
  colorScheme: 'light' | 'dark',
  chips = false,
) {
  const primary = 'rgb(76, 179, 131)';
  const surface = 'rgb(16, 28, 24)';
  const chip = 'rgb(27, 58, 45)';
  const chipInk = 'rgb(191, 227, 207)';
  const states = await controls.evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      const { height, width } = node.getBoundingClientRect();
      return {
        selected:
          node.getAttribute('aria-pressed') === 'true' ||
          node.getAttribute('aria-current') === 'page' ||
          node.querySelector('input:checked') !== null,
        fill: style.backgroundColor,
        text: style.color,
        border: style.borderTopColor,
        borderWidth: Number.parseFloat(style.borderTopWidth),
        weight: Number(style.fontWeight),
        height,
        width,
      };
    }),
  );
  expect(states.map(({ selected }) => selected)).toEqual(
    expect.arrayContaining([true, false]),
  );
  for (const [index, state] of states.entries()) {
    expect(state.height).toBeGreaterThanOrEqual(44);
    expect(state.width).toBeGreaterThanOrEqual(44);
    expect(contrastRatio(state.text, state.fill)).toBeGreaterThanOrEqual(4.5);
    if (state.selected) {
      expect(state.weight).toBeGreaterThanOrEqual(600);
      expect(state.fill, colorScheme).toBe(chip);
      expect(state.text, colorScheme).toBe(chipInk);
      expect(state.border).toBe(primary);
      expect(contrastRatio(state.border, state.fill)).toBeGreaterThanOrEqual(3);
    } else {
      expect(state.fill).toBe(surface);
      expect(state.borderWidth).toBe(1);
      expect(contrastRatio(state.border, state.fill)).toBeGreaterThanOrEqual(3);
    }
    if (chips) {
      const icon = controls.nth(index).locator('svg');
      if (state.selected) {
        await expect(icon).toBeVisible();
        await expect(icon).toHaveAttribute('aria-hidden', 'true');
      } else {
        await expect(icon).toBeHidden();
      }
    }
  }
}

const deadlineBadge = ['rgb(48, 52, 43)', 'rgb(231, 215, 142)'] as const;
const badgeColors: Record<string, readonly [string, string]> = {
  consultation_close: deadlineBadge,
  reminder: deadlineBadge,
  effective: ['rgb(30, 92, 71)', 'rgb(234, 243, 238)'],
  publication: ['rgb(27, 58, 45)', 'rgb(145, 214, 175)'],
  consultation_open: ['rgb(22, 39, 33)', 'rgb(157, 179, 169)'],
};

export async function expectEventBadgeContrast(
  badges: Locator,
  colorScheme: 'light' | 'dark',
  kinds: string[],
  info: TestInfo,
) {
  const styles = await badges.evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      return {
        kind: node.getAttribute('data-badge') ?? '',
        text: style.color,
        fill: style.backgroundColor,
        weight: style.fontWeight,
        radius: style.borderTopLeftRadius,
        shadow: style.boxShadow,
      };
    }),
  );
  expect([...new Set(styles.map(({ kind }) => kind))].sort()).toEqual(
    [...kinds].sort(),
  );
  const ratios = styles.map(({ kind, text, fill, weight, radius, shadow }) => {
    const colors = badgeColors[kind];
    if (!colors) throw new Error('Unexpected event badge: ' + kind);
    const [badgeFill, badgeText] = colors;
    expect(text, kind).toBe(badgeText);
    expect(fill, kind).toBe(badgeFill);
    expect(weight).toBe('600');
    expect(radius).toBe('999px');
    expect(shadow).toBe('none');
    const ratio = contrastRatio(text, fill);
    expect(ratio, `${colorScheme} ${kind}`).toBeGreaterThanOrEqual(4.5);
    return { kind, ratio };
  });
  await info.attach(`event-badge-contrast-${colorScheme}`, {
    body: JSON.stringify(ratios),
    contentType: 'application/json',
  });
}

async function readUncheckedChoiceBorders(
  page: Page,
): Promise<ChoiceBorderMeasurement[]> {
  const measurements = await page
    .locator(
      '.onboarding-option[aria-pressed="false"] > .onboarding-mark-choice:visible',
    )
    .evaluateAll((marks) =>
      marks.map((mark) => {
        const button = mark.closest('button');
        if (!button) throw new Error('Missing choice button');
        let background: string | undefined;
        for (
          let element: Element | null = button;
          element;
          element = element.parentElement
        ) {
          const color = getComputedStyle(element).backgroundColor;
          if (color === 'transparent' || color === 'rgba(0, 0, 0, 0)') continue;
          if (!color.startsWith('rgb(')) {
            throw new Error('Expected an opaque choice background');
          }
          background = color;
          break;
        }
        if (!background) throw new Error('Missing choice background');
        const style = getComputedStyle(mark);
        return {
          row: button.classList.contains('onboarding-option-all')
            ? ('select-all' as const)
            : ('ordinary' as const),
          border: style.borderTopColor,
          background,
          borderWidth: Number.parseFloat(style.borderTopWidth),
          borderStyle: style.borderTopStyle,
        };
      }),
    );
  return measurements.map((mark) => ({
    ...mark,
    ratio: contrastRatio(mark.border, mark.background),
  }));
}

export async function expectBuilderChoiceContrast(page: Page, info: TestInfo) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    const measurements = await readUncheckedChoiceBorders(page);
    await info.attach('unchecked-choice-contrast-' + colorScheme, {
      body: JSON.stringify(measurements),
      contentType: 'application/json',
    });
    expect(measurements.map(({ row }) => row)).toEqual(
      expect.arrayContaining(['ordinary', 'select-all']),
    );
    for (const mark of measurements) {
      expect(mark.borderWidth).toBeGreaterThan(0);
      expect(mark.borderStyle).toBe('solid');
      expect(mark.ratio, colorScheme + ' ' + mark.row).toBeGreaterThanOrEqual(
        3,
      );
    }
    const first = measurements[0];
    if (!first) throw new Error('Missing unchecked choice');
    const selected = await page
      .locator('.onboarding-option[aria-pressed="true"]:visible')
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const mark = button.querySelector('.onboarding-mark-choice');
          if (!mark) throw new Error('Missing choice mark');
          const style = getComputedStyle(button);
          const markStyle = getComputedStyle(mark);
          return {
            text: style.color,
            fill: style.backgroundColor,
            weight: style.fontWeight,
            edge: style.borderInlineStartColor,
            edgeWidth: style.borderInlineStartWidth,
            mark: markStyle.color,
            markFill: markStyle.backgroundColor,
            markBorder: markStyle.borderTopColor,
            height: button.getBoundingClientRect().height,
          };
        }),
      );
    expect(selected.length).toBeGreaterThan(0);
    for (const choice of selected) {
      const {
        text,
        fill,
        weight,
        edge,
        edgeWidth,
        mark,
        markFill,
        markBorder,
        height,
      } = choice;
      expect(height).toBeGreaterThanOrEqual(44);
      expect(text).toBe('rgb(191, 227, 207)');
      expect(weight).toBe('600');
      expect(edgeWidth).toBe('3px');
      expect(mark).toBe('rgb(6, 20, 15)');
      expect(markFill).toBe('rgb(76, 179, 131)');
      expect(contrastRatio(fill, first.background)).toBeGreaterThan(1);
      expect(fill).toBe('rgb(27, 58, 45)');
      expect(contrastRatio(text, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(mark, markFill)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(edge, fill)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(markBorder, fill)).toBeGreaterThanOrEqual(3);
    }
    const choice = page
      .locator('.onboarding-option[aria-pressed="false"]')
      .first();
    await page.keyboard.press('Tab');
    await choice.focus();
    const focus = await choice.evaluate((button) => {
      const { outlineColor, outlineStyle, outlineWidth } =
        getComputedStyle(button);
      return { outlineColor, outlineStyle, outlineWidth };
    });
    expect(focus.outlineStyle).toBe('solid');
    expect(Number.parseFloat(focus.outlineWidth)).toBeGreaterThan(0);
    expect(
      contrastRatio(focus.outlineColor, first.background),
    ).toBeGreaterThanOrEqual(3);
  }
}
