import Link from 'next/link';
import type { ReactNode } from 'react';
import { parseSender } from '../auth/smtp';
import { Wordmark } from '../brand/wordmark';
import { ThemeToggle } from '../theme/controls';
import { LegalLinks } from './legal-links';

export function legalContact() {
  return parseSender(process.env.SMTP_FROM ?? '')?.address;
}

export function LegalPage({
  title,
  contact,
  children,
}: {
  title: string;
  contact?: string;
  children: ReactNode;
}) {
  return (
    <div className="landing">
      <header className="landing-bar">
        <Link href="/" prefetch={false}>
          <Wordmark />
        </Link>
        <ThemeToggle />
      </header>
      <main className="legal-document">
        <h1>{title}</h1>
        <p className="legal-updated">
          آخر تحديث <time dateTime="2026-12-05">٥ ديسمبر ٢٠٢٦</time>
        </p>
        {children}
        {contact && (
          <section>
            <h2>التواصل</h2>
            <p>
              <a
                href={`mailto:${encodeURIComponent(contact).replace('%40', '@')}`}
              >
                تواصل معنا عبر البريد
              </a>
            </p>
          </section>
        )}
      </main>
      <footer className="landing-bar landing-footer">
        <Wordmark />
        <LegalLinks />
      </footer>
    </div>
  );
}
