import Link from 'next/link';
import { ThemeToggle } from '../theme/controls';
import { landingCopy as copy } from './copy';
import { DeletionNotice } from './deletion-notice';
import { LandingPreview } from './landing-preview';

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
        <div className="onboarding-brand">
          <span className="onboarding-mark">
            <svg
              viewBox="0 0 24 24"
              data-testid="landing-brand-mark"
              aria-hidden="true"
              focusable="false"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
              <path d="M8 3.5v4m8-4v4M4 10h16m-12 4h2m4 0h2m-8 3h2m4 0h2" />
            </svg>
          </span>
          {copy.hero.brand}
        </div>
        <div className="theme-header-actions">
          <SignInLink />
          <ThemeToggle />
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
          <LandingPreview />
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
        </section>
        <section
          className="landing-section landing-trust"
          aria-labelledby="landing-trust"
        >
          <h2 id="landing-trust">{copy.trust.title}</h2>
          <p>{copy.trust.note}</p>
          <p>{copy.trust.body}</p>
        </section>
        <section className="landing-section" aria-labelledby="landing-channels">
          <h2 id="landing-channels">{copy.channels.title}</h2>
          <div className="landing-channels">
            {Object.entries(copy.channels.items).map(
              ([key, { title, body }]) => (
                <article key={key} className="landing-channel">
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              ),
            )}
          </div>
        </section>
        <section
          className="landing-section landing-reading"
          aria-labelledby="landing-steps"
        >
          <h2 id="landing-steps">{copy.steps.title}</h2>
          <ol className="landing-steps">
            {copy.steps.items.map(([title, body]) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>
        <section
          className="landing-section landing-reading"
          aria-labelledby="landing-faq"
        >
          <h2 id="landing-faq">{copy.faq.title}</h2>
          {copy.faq.items.map(([question, answer]) => (
            <details key={question} className="landing-faq">
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
          <details className="landing-faq">
            <summary>{copy.faq.install.question}</summary>
            <p>{copy.faq.install.hint}</p>
            <p>{copy.faq.install.steps}</p>
          </details>
        </section>
        <section className="landing-closing" aria-labelledby="landing-closing">
          <h2 id="landing-closing">{copy.closing.title}</h2>
          <BuildLink />
        </section>
      </main>
      <footer className="landing-bar landing-footer">
        <span>{copy.footer.brand}</span>
        <SignInLink />
      </footer>
    </div>
  );
}
