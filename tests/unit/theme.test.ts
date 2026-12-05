import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { themeCopy } from '../../src/modules/theme/copy';
import {
  parseTheme,
  themeColors,
  themeCookie,
} from '../../src/modules/theme/preference';

it('uses the page backgrounds for light and dark browser chrome', () => {
  expect(themeColors).toEqual({ light: '#F7F5EF', dark: '#101820' });
});

it.each(['system', 'light', 'dark'] as const)(
  'keeps the %s choice',
  (theme) => {
    expect(parseTheme(theme)).toBe(theme);
    expect(themeCookie(theme)).toBe(
      `roznama-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
  },
);

it.each([undefined, '', 'Dark', ' dark ', 'night', 'dark; Secure'])(
  'uses System for an invalid cookie value %s',
  (value) => {
    expect(parseTheme(value)).toBe('system');
  },
);

it('uses the approved appearance labels in both copy files', () => {
  expect(themeCopy).toEqual(deck.theme);
  expect(themeCopy).toEqual({
    title: 'المظهر',
    choices: {
      system: 'تلقائي (حسب الجهاز)',
      light: 'فاتح',
      dark: 'داكن',
    },
  });
});
