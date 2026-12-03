import { expect, type Page, type TestInfo } from '@playwright/test';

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
  const [red, green, blue] = channels.map((value) => {
    const channel = value / 255;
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

export async function expectUncheckedChoiceContrast(
  page: Page,
  info: TestInfo,
) {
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
  }
}
