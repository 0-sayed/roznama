import type { MetadataRoute } from 'next';
import { brandAssetUrl } from '../modules/brand/asset-url';
import { installedAppName } from '../modules/pwa/copy';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'روزنامة الأنظمة السعودية',
    short_name: installedAppName,
    lang: 'ar',
    dir: 'rtl',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#0A1411',
    background_color: '#0A1411',
    icons: [
      {
        src: brandAssetUrl('/icons/roznama-192.png'),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: brandAssetUrl('/icons/roznama-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: brandAssetUrl('/icons/roznama-maskable-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: brandAssetUrl('/icons/roznama-monochrome.svg'),
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'monochrome',
      },
    ],
  };
}
