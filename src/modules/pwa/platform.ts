export type InstallPlatform = 'ios' | 'chromium' | 'external';

export const standaloneQuery = '(display-mode: standalone)';

export function isStandalone() {
  return (
    window.matchMedia(standaloneQuery).matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

type Device = Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>;

export function isAppleMobile({ userAgent, platform, maxTouchPoints }: Device) {
  return (
    /\b(iPhone|iPad|iPod)\b/u.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1)
  );
}

export function detectInstallPlatform(device: Device): InstallPlatform | null {
  const { userAgent } = device;
  if (/(?:WhatsApp|Instagram|FBAN|FBAV|FB_IAB)/iu.test(userAgent))
    return 'external';
  if (
    /\bAndroid\b/u.test(userAgent) &&
    /; wv\)|\bVersion\/\d+(?:\.\d+)+\s+Chrome\//u.test(userAgent)
  )
    return 'external';
  if (isAppleMobile(device)) {
    return /\bVersion\/.*\bSafari\//u.test(userAgent) ? 'ios' : 'external';
  }
  return /\b(?:Chrome|Chromium)\//u.test(userAgent) ? 'chromium' : null;
}
