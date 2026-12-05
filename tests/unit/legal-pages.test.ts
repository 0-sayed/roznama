import { afterEach, expect, it, vi } from 'vitest';
import PrivacyPage, { metadata as privacy } from '../../src/app/privacy/page';
import TermsPage, { metadata as terms } from '../../src/app/terms/page';

afterEach(() => vi.unstubAllEnvs());

it('identifies both public legal pages and uses the configured sender address', () => {
  vi.stubEnv('SMTP_FROM', 'Roznama <fixture@example.test>');
  expect(privacy.title).toBe('سياسة الخصوصية');
  expect(terms.title).toBe('شروط الاستخدام');
  for (const page of [PrivacyPage, TermsPage]) {
    expect(page().props).toMatchObject({ contact: 'fixture@example.test' });
  }
});

it('keeps the private admin allowlist out of public contact links', () => {
  vi.stubEnv('SMTP_FROM', 'invalid sender');
  vi.stubEnv('ADMIN_EMAIL_ALLOWLIST', 'admin@example.test');
  for (const page of [PrivacyPage, TermsPage]) {
    expect(page().props.contact).toBeUndefined();
  }
});
