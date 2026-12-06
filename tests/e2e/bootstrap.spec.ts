import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test('Arabic bootstrap shell and metadata', async ({
  page,
  request,
}, testInfo) => {
  const home = await page.goto('/');
  expect(home?.status()).toBe(200);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(
    page.getByRole('heading', {
      name: 'كل جديد في الأنظمة، في روزنامتك.',
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  await expect(
    page.locator('link[rel="icon"][type="image/svg+xml"]'),
  ).toHaveAttribute('href', '/icons/roznama.svg?v=t011');
  const icoLink = page.locator('link[rel="icon"][type="image/x-icon"]');
  await expect(icoLink).toHaveAttribute('href', '/favicon.ico?v=t011');
  await expect(icoLink).toHaveAttribute('sizes', '16x16 32x32 48x48');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/icons/apple-touch-icon.png?v=t011',
  );
  await expect(
    page.locator('meta[name="apple-mobile-web-app-title"]'),
  ).toHaveAttribute('content', 'روزنامة الأنظمة');

  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  expect(await manifest.json()).toMatchObject({
    name: 'روزنامة الأنظمة السعودية',
    short_name: 'روزنامة الأنظمة',
    lang: 'ar',
    dir: 'rtl',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#0A1411',
    background_color: '#0A1411',
    icons: [
      {
        src: '/icons/roznama-192.png?v=t011',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/roznama-512.png?v=t011',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/roznama-maskable-512.png?v=t011',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/roznama-monochrome.svg?v=t011',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'monochrome',
      },
    ],
  });
  for (const [filename, contentType] of [
    ['roznama-192.png', /^image\/png$/],
    ['roznama-512.png', /^image\/png$/],
    ['roznama-maskable-512.png', /^image\/png$/],
    ['apple-touch-icon.png', /^image\/png$/],
    ['favicon.ico', /^image\/(x-icon|vnd\.microsoft\.icon)$/],
    ['favicon.svg', /^image\/svg\+xml$/],
    ['roznama.svg', /^image\/svg\+xml$/],
    ['roznama-monochrome.svg', /^image\/svg\+xml$/],
  ] as const) {
    const icon = await request.get('/icons/' + filename + '?v=t011');
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']?.split(';')[0]).toMatch(contentType);
  }
  const rootIcon = await request.get('/favicon.ico');
  expect(rootIcon.status()).toBe(200);
  expect(rootIcon.headers()['content-type']).toBe('image/x-icon');
  const versionedIcon = await request.get('/favicon.ico?v=t011');
  expect(versionedIcon.status()).toBe(200);
  expect(await versionedIcon.body()).toEqual(await rootIcon.body());
  const faviconSvg = await request.get('/icons/favicon.svg?v=t011');
  const roznamaSvg = await request.get('/icons/roznama.svg?v=t011');
  expect(await faviconSvg.body()).toEqual(await roznamaSvg.body());

  const worker = await request.get('/sw.js');
  expect(worker.status()).toBe(200);
  expect(worker.headers()['cache-control']).toBe('no-cache');
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(health.headers()['cache-control']).toBe('no-store');
  expect(health.headers()['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  const revision = process.env.ROZNAMA_REVISION ?? '';
  expect(await health.json()).toEqual({
    status: 'ok',
    database: 'ready',
    revision: /^[a-f0-9]{40}$/.test(revision) ? revision : null,
  });

  const responses = {
    '/': home,
    '/api/health': health,
    '/manifest.webmanifest': manifest,
    '/sw.js': worker,
  };
  for (const [route, response] of Object.entries(responses)) {
    expect
      .soft(
        response?.headers()['x-powered-by'],
        `${route} must omit x-powered-by`,
      )
      .toBeUndefined();
  }

  const evidence = process.env.T000_EVIDENCE_DIR;
  if (evidence) {
    const width = testInfo.project.name === 'chromium-desktop' ? 1440 : 390;
    await page.screenshot({
      path: join(evidence, 'shell-' + String(width) + '.png'),
      scale: 'css',
    });
  }
});
