import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/readex-pro/arabic-600.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { landingCopy } from '@/modules/landing/copy';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: landingCopy.metadata.title,
    template: '%s | ' + landingCopy.metadata.title,
  },
  robots: { index: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
