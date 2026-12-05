'use client';

import { AppleLogoIcon, GoogleLogoIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { deletionDestination } from '@/modules/landing/deletion-notice';
import { installationStorageKey } from '../../reminders/ui/foreground-banner';
import { clearDraftState } from './draft-state';
import { settingsCopy as copy } from './settings-copy';
import { googleCalendarHref } from './settings-feed-links';

export function SettingsDialog({
  title,
  label,
  dismiss,
  children,
}: {
  title: string;
  label?: string;
  dismiss: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);

  return (
    <dialog
      ref={panel}
      className="settings-dialog"
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <section className="settings-dialog-content">
        <h2 id={titleId}>{title}</h2>
        {children}
      </section>
    </dialog>
  );
}

const feedLinksSchema = z.object({ appleUrl: z.string(), copyUrl: z.string() });
type FeedLinks = z.infer<typeof feedLinksSchema>;

async function feedLinks(
  action: 'open' | 'rotate',
  signal?: AbortSignal,
): Promise<FeedLinks> {
  const response = await fetch('/api/settings/feed', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
    signal,
  });
  if (!response.ok) throw new Error('Feed unavailable');
  return feedLinksSchema.parse(await response.json());
}

export function SubscriptionSheet({ dismiss }: { dismiss: () => void }) {
  const [links, setLinks] = useState<FeedLinks>();
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const urlField = useRef<HTMLInputElement>(null);
  const text = copy.subscription;

  useEffect(() => {
    const controller = new AbortController();
    void feedLinks('open', controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) setLinks(loaded);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (manualCopy) urlField.current?.select();
  }, [manualCopy]);

  async function copyUrl() {
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links.copyUrl);
      setNotice(text.copiedToast);
    } catch {
      if (manualCopy) urlField.current?.select();
      setManualCopy(true);
      setNotice(text.selectedToast);
    }
  }

  async function rotate() {
    setLinks(undefined);
    setManualCopy(false);
    setFailed(false);
    setNotice('');
    try {
      setLinks(await feedLinks('rotate'));
      setNotice(text.rotatedToast);
    } catch {
      setFailed(true);
      setLinks(await feedLinks('open').catch(() => undefined));
    }
  }

  return (
    <SettingsDialog title={text.title} dismiss={dismiss}>
      <p>{text.body}</p>
      {links && (
        <>
          <input
            ref={urlField}
            className="settings-feed-url"
            aria-label={text.title}
            dir="ltr"
            readOnly
            value={manualCopy ? links.copyUrl : links.appleUrl}
          />
          <div className="settings-feed-actions">
            <a
              className="onboarding-button onboarding-icon-action"
              href={links.appleUrl}
              rel="noreferrer"
            >
              <AppleLogoIcon size={20} aria-hidden="true" focusable="false" />
              {text.addApple}
            </a>
            <a
              className="onboarding-button onboarding-icon-action"
              href={googleCalendarHref(links.appleUrl)}
              rel="noreferrer"
            >
              <GoogleLogoIcon size={20} aria-hidden="true" focusable="false" />
              {text.addGoogle}
            </a>
          </div>
          <button
            className="onboarding-secondary"
            onClick={() => void copyUrl()}
          >
            {text.copy}
          </button>
          <p className="onboarding-small">{text.googleCopySteps}</p>
          <p className="onboarding-small">{text.googleRefresh}</p>
          <button className="onboarding-link" onClick={() => void rotate()}>
            {text.rotate}
          </button>
        </>
      )}
      {failed && (
        <p role="alert" className="onboarding-error">
          {copy.retry}
        </p>
      )}
      {notice && (
        <p role="status" className="onboarding-note">
          {notice}
        </p>
      )}
      <button className="onboarding-secondary" onClick={dismiss}>
        {copy.close}
      </button>
    </SettingsDialog>
  );
}

export function DeletionSheet({ dismiss }: { dismiss: () => void }) {
  const [status, setStatus] = useState<'idle' | 'deleting' | 'error'>('idle');
  const deleting = status === 'deleting';
  const text = copy.deletion;

  async function confirm() {
    setStatus('deleting');
    try {
      const response = await fetch('/api/settings/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirmed: true }),
      });
      if (!response.ok) throw new Error('Deletion unavailable');
    } catch {
      setStatus('error');
      return;
    }
    try {
      localStorage.removeItem(installationStorageKey);
    } catch {
      /* The server installation is already removed. */
    }
    try {
      clearDraftState();
    } finally {
      window.location.replace(deletionDestination());
    }
  }

  return (
    <SettingsDialog
      title={text.title}
      label={text.label}
      dismiss={() => {
        if (!deleting) dismiss();
      }}
    >
      <p>{text.body}</p>
      <button
        className="onboarding-button settings-delete-confirm"
        disabled={deleting}
        onClick={() => void confirm()}
      >
        {text.confirm}
      </button>
      <button
        className="onboarding-secondary"
        disabled={deleting}
        onClick={dismiss}
        data-initial-focus
      >
        {text.cancel}
      </button>
      {status === 'error' && (
        <p role="alert" className="onboarding-error">
          {copy.retry}
        </p>
      )}
    </SettingsDialog>
  );
}
