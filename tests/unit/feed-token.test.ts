import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { signFeedId, verifyFeedToken } from '../../src/modules/feeds/token';

it('signs_only_the_canonical_id', () => {
  const id = randomUUID();
  const key = 't005-fixture-key';
  const signed = signFeedId(id, key);
  expect(verifyFeedToken(signed, key)).toBe(id);
  expect(verifyFeedToken(signed, key + '-other')).toBeNull();
  for (const bad of [
    signed.replace(id, randomUUID()),
    signed.replace(id, id.toUpperCase()),
    signed + '=',
    signed + '\n',
    signed + '.extra',
    signed.slice(0, -1),
    signed.slice(0, -1) + '/',
  ]) {
    expect(verifyFeedToken(bad, key)).toBeNull();
  }
});
