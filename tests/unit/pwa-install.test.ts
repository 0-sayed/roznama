import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { installBootstrap } from '../../src/modules/pwa/install-bootstrap';
import { detectInstallPlatform } from '../../src/modules/pwa/platform';

const safari = 'Mozilla/5.0 Version/26.0 Mobile Safari/605.1.15';
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8';
const chrome = 'Chrome/131.0.0.0 Mobile Safari/537.36';

describe('install platform', () => {
  it.each([
    ['iPhone ' + safari, 'iPhone', 5, 'ios'],
    [safari, 'MacIntel', 5, 'ios'],
    [safari, 'MacIntel', 0, null],
    [
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome}`,
      'Linux armv8l',
      5,
      'chromium',
    ],
    [
      `${android}; wv) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome}`,
      'Linux armv8l',
      5,
      'external',
    ],
    [
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 ${chrome}`,
      'Linux armv8l',
      5,
      'external',
    ],
    ['Windows Chrome/131.0 Edg/131.0', 'Win32', 0, 'chromium'],
    ['Android Chrome/131.0 WhatsApp/2.0', 'Linux', 5, 'external'],
    ['iPhone ' + safari + ' Instagram', 'iPhone', 5, 'external'],
    ['iPhone FBAN/FBIOS', 'iPhone', 5, 'external'],
    ['iPhone CriOS/131.0 Mobile Safari/604.1', 'iPhone', 5, 'external'],
    ['Desktop Firefox/130.0', 'Linux', 0, null],
  ] as const)(
    'classifies %s on %s with %s touch points',
    (userAgent, platform, maxTouchPoints, expected) => {
      expect(
        detectInstallPlatform({ userAgent, platform, maxTouchPoints }),
      ).toBe(expected);
    },
  );
});

it('captures the early prompt and remembers installation until a fresh page gets an offer', () => {
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  class BrowserWindow extends EventTarget {
    localStorage = localStorage;
    roznamaInstall?: { prompt?: Event; installed: boolean };
  }
  function startPage() {
    const window = new BrowserWindow();
    runInNewContext(installBootstrap, { window, Event });
    return window;
  }

  const firstPage = startPage();
  const early = new Event('beforeinstallprompt', { cancelable: true });
  firstPage.dispatchEvent(early);
  expect(early.defaultPrevented).toBe(true);
  expect(firstPage.roznamaInstall?.prompt).toBe(early);
  firstPage.dispatchEvent(new Event('appinstalled'));
  expect(firstPage.roznamaInstall).toMatchObject({ installed: true });
  expect(firstPage.roznamaInstall?.prompt).toBeUndefined();

  const nextPage = startPage();
  expect(nextPage.roznamaInstall?.installed).toBe(true);
  nextPage.dispatchEvent(
    new Event('beforeinstallprompt', { cancelable: true }),
  );
  expect(nextPage.roznamaInstall?.installed).toBe(false);
});
