import Link from 'next/link';
import { HomeHint } from '@/modules/preferences/ui/home-hint';
import { landingCopy as copy } from './copy';
import { DeletionNotice } from './deletion-notice';

function SignInLink() {
  return (
    <Link className="onboarding-link" href="/sign-in" prefetch={false}>
      {copy.signIn}
    </Link>
  );
}

export function LandingView() {
  return (
    <div className="landing">
      <header className="landing-bar">
        <div className="onboarding-brand">
          <span className="onboarding-mark" aria-hidden="true">
            ▦
          </span>
          {copy.hero.brand}
        </div>
        <SignInLink />
      </header>
      <main className="landing-main">
        <DeletionNotice />
        <div className="landing-hero">
          <h1>{copy.hero.title}</h1>
          <p className="onboarding-lead">{copy.hero.lead}</p>
          <div className="landing-actions">
            <Link className="onboarding-button" href="/build" prefetch={false}>
              {copy.hero.start}
            </Link>
            <p className="onboarding-small">{copy.hero.footer}</p>
          </div>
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
        <section className="landing-section" aria-labelledby="landing-steps">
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
        <section className="landing-section" aria-labelledby="landing-channels">
          <h2 id="landing-channels">{copy.channels.title}</h2>
          <p>{copy.channels.body}</p>
        </section>
        <section className="landing-section" aria-labelledby="landing-install">
          <h2 id="landing-install">{copy.install.title}</h2>
          <HomeHint />
          <p>{copy.install.body}</p>
        </section>
        <section className="landing-section" aria-labelledby="landing-trust">
          <h2 id="landing-trust">{copy.trust.title}</h2>
          <p className="onboarding-note">{copy.trust.note}</p>
          <p>{copy.trust.body}</p>
        </section>
        <section className="landing-section" aria-labelledby="landing-faq">
          <h2 id="landing-faq">{copy.faq.title}</h2>
          {copy.faq.items.map(([question, answer]) => (
            <details key={question} className="landing-faq">
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className="landing-bar landing-footer">
        <span>{copy.footer.brand}</span>
        <SignInLink />
      </footer>
    </div>
  );
}
