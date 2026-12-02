import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { landingCopy } from '../../src/modules/landing/copy';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';

it('preserves the approved landing copy and D11 install hint', () => {
  expect(landingCopy).toEqual(deck.landing);
  expect(landingCopy.hero).toMatchObject({
    brand: deck.home.brand,
    title: deck.home.title,
    lead: deck.home.lead,
    start: deck.home.start,
    footer: deck.home.footer,
  });
  expect(landingCopy.install.hint).toBe(onboardingCopy.home.installTip);
});
