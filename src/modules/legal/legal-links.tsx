import Link from 'next/link';

export const privacyTitle = 'سياسة الخصوصية';
export const termsTitle = 'شروط الاستخدام';

export function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="الخصوصية والشروط">
      <Link href="/privacy" prefetch={false}>
        {privacyTitle}
      </Link>
      <Link href="/terms" prefetch={false}>
        {termsTitle}
      </Link>
    </nav>
  );
}

export function SignInLegalNotice() {
  return (
    <p className="onboarding-small legal-notice">
      بالمتابعة توافق على{' '}
      <Link href="/terms" prefetch={false}>
        {termsTitle}
      </Link>{' '}
      وتقرّ بالاطلاع على{' '}
      <Link href="/privacy" prefetch={false}>
        {privacyTitle}
      </Link>
      .
    </p>
  );
}
