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
  const [primary, onPrimary, surface, ink] =
    colorScheme === 'light'
      ? [
          'rgb(24, 59, 89)',
          'rgb(255, 255, 255)',
          'rgb(255, 255, 255)',
          'rgb(25, 38, 48)',
        ]
      : [
          'rgb(156, 201, 240)',
          'rgb(16, 24, 32)',
          'rgb(25, 36, 46)',
          'rgb(243, 245, 244)',
        ];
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
      if (chips) {
        expect(state.text).toBe(ink);
        expect(state.border).toBe(primary);
        expect(contrastRatio(state.border, state.fill)).toBeGreaterThanOrEqual(
          3,
        );
        expect(contrastRatio(state.fill, surface)).toBeGreaterThan(1);
        expect(contrastRatio(state.fill, surface)).toBeLessThan(1.3);
      } else {
        expect(state.fill).toBe(primary);
        expect(state.text).toBe(onPrimary);
        expect(contrastRatio(state.fill, surface)).toBeGreaterThanOrEqual(3);
      }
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

const deadlineBadge = [
  'rgb(253, 243, 225)',
  'rgb(138, 82, 20)',
  'rgb(244, 190, 114)',
] as const;
const badgeColors: Record<string, readonly [string, string, string]> = {
  consultation_close: deadlineBadge,
  reminder: deadlineBadge,
  effective: ['rgb(232, 239, 246)', 'rgb(24, 59, 89)', 'rgb(156, 201, 240)'],
  publication: ['rgb(238, 242, 239)', 'rgb(23, 98, 72)', 'rgb(132, 214, 176)'],
  consultation_open: [
    'rgb(238, 241, 244)',
    'rgb(51, 71, 91)',
    'rgb(201, 211, 220)',
  ],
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
      let surface = node.parentElement;
      while (
        surface &&
        !getComputedStyle(surface).backgroundColor.startsWith('rgb(')
      ) {
        surface = surface.parentElement;
      }
      if (!surface) throw new Error('Missing opaque badge surface');
      return {
        kind: node.getAttribute('data-badge') ?? '',
        text: style.color,
        fill: style.backgroundColor,
        surface: getComputedStyle(surface).backgroundColor,
        weight: style.fontWeight,
        radius: style.borderTopLeftRadius,
        shadow: style.boxShadow,
      };
    }),
  );
  expect([...new Set(styles.map(({ kind }) => kind))].sort()).toEqual(
    [...kinds].sort(),
  );
  const ratios = styles.map(
    ({ kind, text, fill, surface, weight, radius, shadow }) => {
      const colors = badgeColors[kind];
      if (!colors) throw new Error('Unexpected event badge: ' + kind);
      const [lightFill, lightText, darkText] = colors;
      expect(text, kind).toBe(colorScheme === 'dark' ? darkText : lightText);
      expect(weight).toBe('600');
      expect(radius).toBe('999px');
      expect(shadow).toBe('none');
      let background = fill;
      if (colorScheme === 'dark') {
        const tint = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(fill);
        if (!tint)
          throw new Error('Expected a translucent badge tint: ' + fill);
        const channels = tint.slice(1, 4).map(Number);
        const opacity = Number(tint[4]);
        const base = surface.match(/\d+/g)?.map(Number) ?? [];
        expect(`rgb(${channels.join(', ')})`).toBe(darkText);
        expect(opacity).toBeGreaterThanOrEqual(0.16);
        expect(opacity).toBeLessThanOrEqual(0.2);
        background = `rgb(${base.map((channel, index) => channel * (1 - opacity) + (channels[index] ?? 0) * opacity).join(', ')})`;
      } else {
        expect(fill, kind).toBe(lightFill);
      }
      const ratio = contrastRatio(text, background);
      expect(ratio, `${colorScheme} ${kind}`).toBeGreaterThanOrEqual(4.5);
      return { kind, ratio };
    },
  );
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
    await page.emulateMedia({
      colorScheme: colorScheme === 'light' ? 'dark' : 'light',
    });
    await page
      .context()
      .addCookies([
        { name: 'roznama-theme', value: colorScheme, url: page.url() },
      ]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      colorScheme,
    );
    await expect(page.locator('html')).toHaveCSS('color-scheme', colorScheme);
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
            ink: getComputedStyle(document.body).color,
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
        ink,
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
      expect(text).toBe(ink);
      expect(weight).toBe('600');
      expect(edgeWidth).toBe('3px');
      expect(mark).toBe('rgb(255, 255, 255)');
      expect(markFill).toBe('rgb(24, 59, 89)');
      expect(contrastRatio(fill, first.background)).toBeGreaterThan(1);
      expect(contrastRatio(fill, first.background)).toBeLessThan(1.3);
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
