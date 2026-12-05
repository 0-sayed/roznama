import { expect, it } from 'vitest';
import deck from '../../planning/context/design/copy-deck.json';
import { landingCopy } from '../../src/modules/landing/copy';

it('keeps the landing identity and describes current reminder and feed options', () => {
  expect(landingCopy.hero).toEqual(deck.landing.hero);
  expect(landingCopy.preview).toEqual(deck.landing.preview);
  expect(landingCopy.metadata).toEqual(deck.landing.metadata);
  expect(landingCopy.sources.items.map(([title]) => title)).toEqual([
    'أم القرى',
    'منصة استطلاع',
  ]);
  expect(landingCopy.channels.items).toMatchObject({
    email: { body: 'تذكير على بريدك قبل الموعد.' },
    push: { body: 'إشعارات على الجوال والكمبيوتر بعد تفعيلها.' },
    feed: { body: 'أضف مواعيد روزنامة لتقويمك من الإعدادات.' },
  });
  expect(landingCopy.trust.note).toContain('المصدر الرسمي');
  expect(landingCopy).not.toHaveProperty('steps');
  expect(landingCopy.faq).not.toHaveProperty('install');
});
