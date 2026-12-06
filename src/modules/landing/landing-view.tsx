import { SignInIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import { HorizontalWordmark } from '../brand/wordmark';
import { LegalLinks } from '../legal/legal-links';
import { installedAppName } from '../pwa/copy';
import { InstallFaq, InstallHeaderButton } from '../pwa/ui/install-provider';
import { ThemeToggle } from '../theme/controls';
import { landingCopy as copy } from './copy';
import { DeletionNotice } from './deletion-notice';
import { FaqItem } from './faq-item';
import { LandingPhone } from './landing-phone';

function SignInLink() {
  return (
    <Link className="onboarding-link" href="/sign-in" prefetch={false}>
      {copy.signIn}
    </Link>
  );
}

function BuildLink() {
  return (
    <Link className="onboarding-button" href="/build" prefetch={false}>
      {copy.hero.start}
    </Link>
  );
}

export function LandingView() {
  return (
    <div className="landing">
      <header className="landing-bar">
        <HorizontalWordmark compact />
        <div className="header-actions">
          <Link
            className="header-action header-sign-in"
            href="/sign-in"
            prefetch={false}
            aria-label={copy.signIn}
          >
            <SignInIcon size={20} aria-hidden="true" focusable="false" />
            <span>{copy.signIn}</span>
          </Link>
          <ThemeToggle />
          <InstallHeaderButton />
        </div>
      </header>
      <main className="landing-main">
        <DeletionNotice />
        <div className="landing-hero">
          <div className="landing-intro">
            <h1>{copy.hero.title}</h1>
            <p className="onboarding-lead">{copy.hero.lead}</p>
            <div className="landing-actions">
              <BuildLink />
              <p className="onboarding-small">{copy.hero.footer}</p>
            </div>
          </div>
          <LandingPhone />
        </div>
        <section className="landing-section" aria-labelledby="landing-sources">
          <h2 id="landing-sources">{copy.sources.title}</h2>
          <div className="landing-sources">
            {copy.sources.items.map(([title, body]) => (
              <div key={title} className="landing-source">
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
          <div className="landing-trust">
            <h3>{copy.trust.title}</h3>
            <p>{copy.trust.note}</p>
          </div>
        </section>
        <section className="landing-section" aria-labelledby="landing-channels">
          <h2 id="landing-channels">{copy.channels.title}</h2>
          <div className="landing-channels">
            {Object.entries(copy.channels.items).map(
              ([key, { title, body }]) => (
                <article
                  key={key}
                  className="landing-channel"
                  data-channel={key}
                >
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              ),
            )}
          </div>
        </section>
        <section className="landing-section" aria-labelledby="landing-faq">
          <h2 id="landing-faq">{copy.faq.title}</h2>
          {copy.faq.items.map(([question, answer]) => (
            <FaqItem key={question} question={question}>
              <p>{answer}</p>
            </FaqItem>
          ))}
          <InstallFaq title={`كيف أثبّت ${installedAppName}؟`} />
        </section>
        <section className="landing-closing" aria-labelledby="landing-closing">
          <h2 id="landing-closing">{copy.closing.title}</h2>
          <BuildLink />
        </section>
      </main>
      <footer className="landing-bar landing-footer">
        <HorizontalWordmark />
        <SignInLink />
        <LegalLinks />
      </footer>
    </div>
  );
}
