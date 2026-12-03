export type Theme = 'system' | 'light' | 'dark';

export const themeCookieName = 'roznama-theme';

export function parseTheme(value: string | undefined): Theme {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function themeCookie(theme: Theme): string {
  return `${themeCookieName}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export const themeColors = { light: '#eef3f0', dark: '#0a1411' } as const;

export const themeMedia = {
  light: '(prefers-color-scheme: light)',
  dark: '(prefers-color-scheme: dark)',
} as const;
