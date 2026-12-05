'use client';

import { MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { themeCopy as copy } from './copy';
import { themeColors, themeCookie, themeMedia, type Theme } from './preference';

const themeChoices = ['system', 'light', 'dark'] as const;
const nextTheme = { system: 'light', light: 'dark', dark: 'system' } as const;
const icon = {
  system: MonitorIcon,
  light: SunIcon,
  dark: MoonIcon,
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
  const Icon = icon[theme];
  return (
    <button
      type="button"
      className="header-action header-action-icon"
      aria-label={label}
      title={label}
      onClick={() => {
        choose(nextTheme[theme]);
      }}
    >
      <Icon size={20} aria-hidden="true" focusable="false" />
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
