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

  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  expect(await manifest.json()).toMatchObject({
    name: 'روزنامة الأنظمة السعودية',
    short_name: 'روزنامة',
    lang: 'ar',
    dir: 'rtl',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    icons: [
      { src: '/icons/roznama-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/roznama-512.png', sizes: '512x512', type: 'image/png' },
    ],
  });
  for (const size of [192, 512]) {
    const icon = await request.get('/icons/roznama-' + String(size) + '.png');
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']).toBe('image/png');
  }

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
