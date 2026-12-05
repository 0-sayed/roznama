import { z } from 'zod';
import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { onboardingCopy } from '../../src/modules/preferences/onboarding-copy';

it('keeps every approved help title, body and dismissal verbatim', () => {
  const root = 'planning/context/';
  const prototype = readFileSync(
    root + 'sources/inputs/prototype.html',
    'utf8',
  );
  const staticTerms = /const TERMS = (\{[\s\S]*?\n  \});/.exec(prototype)?.[1];
  ok(staticTerms);
  const pairs = z
    .record(z.string(), z.tuple([z.string(), z.string()]))
    .parse(runInNewContext('(' + staticTerms + ')', {}, { timeout: 100 }));
  const terms = Object.fromEntries(
    Object.entries(pairs).map(([key, [title, body]]) => [key, { title, body }]),
  );
  const deck = JSON.parse(readFileSync(root + 'design/copy-deck.json', 'utf8'));
  expect(Object.keys(terms)).toHaveLength(16);
  expect(onboardingCopy.terms).toEqual({ entries: terms, dismiss: 'فهمت' });
  expect(onboardingCopy.terms).toEqual(deck.terms);
  expect(prototype).toContain('فهمت');
});

it('uses the exact production iPhone setup hint', () => {
  expect(onboardingCopy.home.installTip).toBe(
    'على الآيفون: افتح الرابط في Safari، ثم أضفه للشاشة الرئيسية عشان توصلك الإشعارات.',
  );
});

it('uses the Arabic Google branding label in the sign-in form and copy deck', () => {
  const deck = JSON.parse(
    readFileSync('planning/context/design/copy-deck.json', 'utf8'),
  );
  expect(onboardingCopy.signin.google).toBe('المتابعة باستخدام حساب Google');
  expect(deck.signin.google).toBe(onboardingCopy.signin.google);
});
