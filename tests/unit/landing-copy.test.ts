import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { landingCopy } from '../../src/modules/landing/copy';

it('matches the approved landing copy deck', () => {
  expect(landingCopy).toEqual(deck.landing);
});

it('uses the full client brand and creation action', () => {
  expect(landingCopy.hero.brand).toBe('روزنامة الأنظمة السعودية');
  expect(landingCopy.hero.start).toBe('أنشئ روزنامتي');
});
