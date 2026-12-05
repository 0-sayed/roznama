import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '../../brand/wordmark';
import { InstallHeaderButton } from '../../pwa/ui/install-provider';
import { onboardingCopy as copy } from '../onboarding-copy';

export function OnboardingShell({
  title,
  back,
  children,
  actions,
  headerAction,
  layout,
  home = false,
}: {
  title: string;
  back?: string;
  children: ReactNode;
  actions?: ReactNode;
  headerAction?: ReactNode;
  layout?: 'calendar' | 'settings' | 'builder';
  home?: boolean;
}) {
  return (
    <main
      className={home ? 'onboarding onboarding-home' : 'onboarding'}
      data-layout={layout}
    >
      <header className="onboarding-header">
        {!home && back && (
          <Link
            href={back}
            prefetch={false}
            className="onboarding-back"
            aria-label={copy.backAria}
          >
            <CaretRightIcon size={24} aria-hidden="true" focusable="false" />
          </Link>
        )}
        <Wordmark />
        <h1>{title}</h1>
        {headerAction ? (
          <div className="header-actions">
            {headerAction}
            <InstallHeaderButton />
          </div>
        ) : (
          <InstallHeaderButton />
        )}
      </header>
      <div className="onboarding-content">{children}</div>
      {actions && <footer className="onboarding-actions">{actions}</footer>}
    </main>
  );
}
