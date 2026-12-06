import '@fontsource/noto-naskh-arabic/600.css';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { brandAssetUrl } from '@/modules/brand/asset-url';
import { landingCopy } from '@/modules/landing/copy';
import { installBootstrap } from '@/modules/pwa/install-bootstrap';
import { InstallProvider } from '@/modules/pwa/ui/install-provider';
import { ServiceWorker } from '@/modules/pwa/ui/service-worker';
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

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0A1411',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <script
          id="roznama-install-bootstrap"
          dangerouslySetInnerHTML={{ __html: installBootstrap }}
        />
      </head>
      <body>
        <ServiceWorker />
        <InstallProvider>{children}</InstallProvider>
      </body>
    </html>
  );
}
