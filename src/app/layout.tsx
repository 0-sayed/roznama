import '@fontsource/noto-naskh-arabic/600.css';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { brandAssetUrl } from '@/modules/brand/asset-url';
import { landingCopy } from '@/modules/landing/copy';
import { installBootstrap } from '@/modules/pwa/install-bootstrap';
import { InstallProvider } from '@/modules/pwa/ui/install-provider';
import { ServiceWorker } from '@/modules/pwa/ui/service-worker';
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
  icons: {
    icon: [
      {
        url: brandAssetUrl('/icons/roznama.svg'),
        sizes: 'any',
        type: 'image/svg+xml',
      },
      {
        url: brandAssetUrl('/favicon.ico'),
        sizes: '16x16 32x32 48x48',
        type: 'image/x-icon',
      },
    ],
    apple: [
      { url: brandAssetUrl('/icons/apple-touch-icon.png'), sizes: '180x180' },
    ],
  },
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
      <head>
        <script
          id="roznama-install-bootstrap"
          dangerouslySetInnerHTML={{ __html: installBootstrap }}
        />
      </head>
      <body>
        <ThemeProvider initialTheme={theme}>
          <ServiceWorker />
          <InstallProvider>{children}</InstallProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
