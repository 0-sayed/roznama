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
import { installedAppName } from '@/modules/pwa/copy';
import { installBootstrap } from '@/modules/pwa/install-bootstrap';
import { InstallProvider } from '@/modules/pwa/ui/install-provider';
import { ServiceWorker } from '@/modules/pwa/ui/service-worker';
import { ThemeProvider } from '@/modules/theme/controls';
import { parseTheme, themeCookieName } from '@/modules/theme/preference';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: landingCopy.metadata.title,
    template: '%s | ' + landingCopy.metadata.title,
  },
  robots: { index: false },
  appleWebApp: { title: installedAppName },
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

export const viewport: Viewport = {
  themeColor: '#0A1411',
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const theme = parseTheme((await cookies()).get(themeCookieName)?.value);
  return (
    <html lang="ar" dir="rtl" data-theme={theme}>
      <head>
        <script
          id="roznama-install-bootstrap"
          dangerouslySetInnerHTML={{ __html: installBootstrap }}
        />
      </head>
      <body>
        <ServiceWorker />
        <ThemeProvider initialTheme={theme}>
          <InstallProvider>{children}</InstallProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
