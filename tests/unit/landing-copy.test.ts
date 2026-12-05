import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { landingCopy } from '../../src/modules/landing/copy';

it('matches the approved landing copy deck', () => {
  expect(landingCopy).toEqual(deck.landing);
});
