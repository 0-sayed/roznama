'use client';

import { DownloadSimpleIcon } from '@phosphor-icons/react';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { FaqItem } from '../../landing/faq-item';
import { installChanged } from '../install-bootstrap';
import {
  detectInstallPlatform,
  isStandalone,
  standaloneQuery,
  type InstallPlatform,
} from '../platform';
import { installTitle } from '../copy';
import { InstallGuide, InstallSheet } from './install-sheet';

const snoozeKey = 'roznama:pwa-snoozed-until';
const snoozeDuration = 14 * 24 * 60 * 60 * 1000;
let temporarySnooze = 0;

function getPlatform(): InstallPlatform | null {
  if (window.roznamaInstall?.installed || isStandalone()) return null;

  const platform = detectInstallPlatform(navigator);
  if (platform === 'external' || platform === 'ios') return platform;
  return window.roznamaInstall?.prompt ? 'chromium' : platform;
}

function snoozedUntil() {
  let until = temporarySnooze;
  try {
    const stored = Number(window.localStorage.getItem(snoozeKey));
    if (Number.isFinite(stored)) until = Math.max(until, stored);
  } catch {
    // Storage can be blocked while the current document remains usable.
  }
  return Number.isFinite(until) && until > Date.now() ? until : 0;
}

function subscribe(change: () => void) {
  const standalone = window.matchMedia(standaloneQuery);
  standalone.addEventListener('change', change);
  const events = [installChanged, 'storage', 'focus', 'pageshow'];
  for (const event of events) window.addEventListener(event, change);
  return () => {
    standalone.removeEventListener('change', change);
    for (const event of events) window.removeEventListener(event, change);
  };
}

const InstallContext = createContext<{
  platform: InstallPlatform | null;
  showCard: boolean;
  activate: (trigger: HTMLButtonElement) => void;
  snooze: () => void;
} | null>(null);

export function InstallProvider({ children }: { children: ReactNode }) {
  const platform = useSyncExternalStore(subscribe, getPlatform, () => null);
  const until = useSyncExternalStore(subscribe, snoozedUntil, () => 0);
  const [guideTrigger, setGuideTrigger] = useState<HTMLButtonElement | null>(
    null,
  );

  useEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(
      () => window.dispatchEvent(new Event(installChanged)),
      Math.min(snoozeDuration, Math.max(0, until - Date.now())),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [until]);

  function snooze() {
    const until = Date.now() + snoozeDuration;
    try {
      window.localStorage.setItem(snoozeKey, String(until));
    } catch {
      temporarySnooze = until;
    }
    window.dispatchEvent(new Event(installChanged));
  }

  function activate(trigger: HTMLButtonElement) {
    const current = getPlatform();
    if (!current) return;
    const state = window.roznamaInstall;
    if (current === 'chromium' && state?.prompt) {
      const { prompt } = state;
      delete state.prompt;
      void prompt.prompt().catch(() => {
        setGuideTrigger(trigger);
      });
      return;
    }
    setGuideTrigger(trigger);
  }

  return (
    <InstallContext.Provider
      value={{ platform, showCard: !!platform && !until, activate, snooze }}
    >
      {children}
      {platform && guideTrigger && (
        <InstallSheet
          platform={platform}
          trigger={guideTrigger}
          dismiss={() => {
            setGuideTrigger(null);
          }}
        />
      )}
    </InstallContext.Provider>
  );
}

export function InstallHeaderButton() {
  const install = useContext(InstallContext);
  if (!install?.platform) return null;
  return (
    <button
      className="header-action install-header-button"
      type="button"
      aria-label={installTitle}
      onClick={(event) => {
        install.activate(event.currentTarget);
      }}
    >
      <DownloadSimpleIcon aria-hidden="true" focusable="false" size={20} />
      <span>{installTitle}</span>
    </button>
  );
}

export function InstallCard() {
  const install = useContext(InstallContext);
  const titleId = useId();
  if (!install?.showCard) return null;
  return (
    <section className="install-card" aria-labelledby={titleId}>
      <h2 id={titleId}>
        <DownloadSimpleIcon aria-hidden="true" focusable="false" size={22} />
        {installTitle}
      </h2>
      <p>افتح روزنامتك مباشرة من الشاشة الرئيسية.</p>
      <div className="install-card-actions">
        <button
          className="onboarding-button"
          type="button"
          onClick={(event) => {
            install.activate(event.currentTarget);
          }}
        >
          {installTitle}
        </button>
        <button
          className="onboarding-secondary"
          type="button"
          onClick={install.snooze}
        >
          لاحقاً
        </button>
      </div>
    </section>
  );
}

export function InstallFaq({ title }: { title: string }) {
  const install = useContext(InstallContext);
  if (!install?.platform) return null;
  return (
    <FaqItem question={title}>
      <InstallGuide platform={install.platform} />
    </FaqItem>
  );
}
