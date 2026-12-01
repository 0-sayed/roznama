import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'روزنامة الأنظمة السعودية',
    short_name: 'روزنامة',
    lang: 'ar',
    dir: 'rtl',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#eef3f0',
    background_color: '#eef3f0',
    icons: [
      { src: '/icons/roznama-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/roznama-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
