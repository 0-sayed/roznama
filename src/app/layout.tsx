import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/readex-pro/arabic-600.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { landingCopy } from '@/modules/landing/copy';
import { ThemeProvider } from '@/modules/theme/controls';
import {
  parseTheme,
  themeColors,
  themeCookieName,
  themeMedia,
} from '@/modules/theme/preference';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: landingCopy.metadata.title,
    template: '%s | ' + landingCopy.metadata.title,
  },
  robots: { index: false },
};

async function deviceTheme() {
  return parseTheme((await cookies()).get(themeCookieName)?.value);
}

export async function generateViewport(): Promise<Viewport> {
  const theme = await deviceTheme();
  return {
    colorScheme: theme === 'system' ? 'light dark' : theme,
    themeColor: (['light', 'dark'] as const).map((scheme) => ({
      media: themeMedia[scheme],
      color: themeColors[theme === 'system' ? scheme : theme],
    })),
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const theme = await deviceTheme();
  return (
    <html
      lang="ar"
      dir="rtl"
      data-theme={theme === 'system' ? undefined : theme}
    >
      <body>
        <ThemeProvider initialTheme={theme}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
