export type Theme = 'light' | 'dark';

export const themeCookieName = 'roznama-theme';

export function parseTheme(value: string | undefined): Theme {
  return value === 'light' ? 'light' : 'dark';
}

export function themeCookie(theme: Theme): string {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  return `${themeCookieName}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
