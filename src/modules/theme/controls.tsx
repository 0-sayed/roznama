'use client';

import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { themeCookie, themeCookieName, type Theme } from './preference';

const themeChoices = { light: 'فاتح', dark: 'داكن' } as const;
const title = 'المظهر';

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
    document.documentElement.dataset.theme = next;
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
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = `${title}، التبديل إلى ${themeChoices[next]}`;
  const Icon = next === 'light' ? SunIcon : MoonIcon;
  return (
    <button
      type="button"
      className="header-action header-action-icon"
      aria-label={label}
      title={label}
      onClick={() => {
        choose(next);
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
      <legend>{title}</legend>
      {(['dark', 'light'] as const).map((choice) => (
        <label key={choice}>
          <input
            type="radio"
            name={themeCookieName}
            value={choice}
            checked={theme === choice}
            onChange={() => {
              choose(choice);
            }}
          />
          {themeChoices[choice]}
        </label>
      ))}
    </fieldset>
  );
}
