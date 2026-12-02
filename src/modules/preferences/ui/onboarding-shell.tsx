import Link from 'next/link';
import type { ReactNode } from 'react';
import { onboardingCopy as copy } from '../onboarding-copy';

export function OnboardingShell({
  title,
  back,
  children,
  actions,
  headerAction,
  home = false,
}: {
  title: string;
  back?: string;
  children: ReactNode;
  actions?: ReactNode;
  headerAction?: ReactNode;
  home?: boolean;
}) {
  return (
    <main className={home ? 'onboarding onboarding-home' : 'onboarding'}>
      <header className="onboarding-header">
        {home ? (
          <div className="onboarding-brand">
            <span className="onboarding-mark" aria-hidden="true">
              ▦
            </span>
            {copy.home.brand}
          </div>
        ) : (
          back && (
            <Link
              href={back}
              prefetch={false}
              className="onboarding-back"
              aria-label={copy.backAria}
            >
              ›
            </Link>
          )
        )}
        <h1>{title}</h1>
        {headerAction}
      </header>
      <div className="onboarding-content">{children}</div>
      {actions && <footer className="onboarding-actions">{actions}</footer>}
    </main>
  );
}
