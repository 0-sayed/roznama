'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { themeCopy as copy } from './copy';
import { themeColors, themeCookie, themeMedia, type Theme } from './preference';

const themeChoices = ['system', 'light', 'dark'] as const;
const nextTheme = { system: 'light', light: 'dark', dark: 'system' } as const;
const icon = {
  system: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  light:
    'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10Z',
  dark: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
};

const ThemeContext = createContext<{
  theme: Theme;
  choose: (theme: Theme) => void;
} | null>(null);

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: Theme;
  children: ReactNode;
}) {
  const router = useRouter();
  const [theme, setTheme] = useState(initialTheme);
  function choose(next: Theme) {
    document.cookie = themeCookie(next);
    const root = document.documentElement;
    if (next === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = next;
    const colorScheme = document.head.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    );
    if (colorScheme)
      colorScheme.content = next === 'system' ? 'light dark' : next;
    for (const scheme of ['light', 'dark'] as const) {
      const tag = document.head.querySelector<HTMLMetaElement>(
        `meta[name="theme-color"][media="${themeMedia[scheme]}"]`,
      );
      if (tag) tag.content = themeColors[next === 'system' ? scheme : next];
    }
    setTheme(next);
    router.refresh();
  }
  return (
    <ThemeContext.Provider value={{ theme, choose }}>
      {children}
    </ThemeContext.Provider>
  );
}

function useTheme() {
  const preference = useContext(ThemeContext);
  if (!preference) throw new Error('Theme controls require ThemeProvider');
  return preference;
}

export function ThemeToggle() {
  const { theme, choose } = useTheme();
  const label = `${copy.title}، ${copy.choices[theme]}`;
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={() => {
        choose(nextTheme[theme]);
      }}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={icon[theme]} />
      </svg>
    </button>
  );
}

export function ThemeOptions() {
  const { theme, choose } = useTheme();
  return (
    <fieldset className="theme-options">
      <legend>{copy.title}</legend>
      {themeChoices.map((choice) => (
        <label key={choice}>
          <input
            type="radio"
            name="roznama-theme"
            value={choice}
            checked={theme === choice}
            onChange={() => {
              choose(choice);
            }}
          />
          {copy.choices[choice]}
        </label>
      ))}
    </fieldset>
  );
}
