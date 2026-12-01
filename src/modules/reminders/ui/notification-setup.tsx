'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { Channel } from '../contracts';
import { notificationCopy, setupCopy } from '../copy';
import { installationStorageKey } from './foreground-banner';
import {
  canStartPush,
  matchesApplicationKey,
  subscribeFromTap,
} from './setup-policy';

type AppleWindow = Window & { pushManager?: PushManager };
type AppleNavigator = Navigator & { standalone?: boolean };
interface Prepared {
  manager: PushManager;
  key: Uint8Array<ArrayBuffer>;
  existing: PushSubscription | null;
}

function device() {
  return {
    iphone: /\biPhone\b/u.test(navigator.userAgent),
    standalone:
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as AppleNavigator).standalone === true,
  };
}

function permission(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'denied';
}

function applicationKey(value: string) {
  return Uint8Array.from(
    atob(
      value.replaceAll('-', '+').replaceAll('_', '/') +
        '='.repeat((4 - (value.length % 4)) % 4),
    ),
    (character) => character.charCodeAt(0),
  );
}

export function NotificationSetup({
  channel: savedChannel,
  publicVapidKey,
  emailAvailable,
}: {
  channel: Channel;
  publicVapidKey: string | null;
  emailAvailable: boolean;
}) {
  const [channel, setChannel] = useState(savedChannel);
  const [selectionComplete, setSelectionComplete] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const calendarLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const { iphone, standalone } = device();
    if (
      !iphone ||
      !standalone ||
      !publicVapidKey ||
      !('Notification' in window)
    )
      return;
    let active = true;
    async function prepare(key: string) {
      try {
        const registration =
          'serviceWorker' in navigator
            ? await navigator.serviceWorker.register('/sw.js', { scope: '/' })
            : undefined;
        const manager =
          (window as AppleWindow).pushManager ?? registration?.pushManager;
        if (!manager) return;
        const existing = await manager.getSubscription();
        if (active) {
          setPrepared({ manager, key: applicationKey(key), existing });
          if (permission() === 'denied') setStatus(notificationCopy.denied);
        }
      } catch {
        if (active) setStatus(notificationCopy.denied);
      }
    }
    void prepare(publicVapidKey);
    return () => {
      active = false;
    };
  }, [publicVapidKey]);

  function finishSelection(
    channel: 'push' | 'email',
    trigger: HTMLButtonElement,
  ) {
    if (document.activeElement === trigger) calendarLink.current?.focus();
    setChannel(channel);
    setSelectionComplete(true);
  }

  async function savePush(
    request: Promise<PushSubscription>,
    trigger: HTMLButtonElement,
  ) {
    try {
      const subscription = (await request).toJSON();
      const response = await fetch('/api/notifications/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          expirationTime: subscription.expirationTime ?? null,
          keys: subscription.keys,
        }),
      });
      if (!response.ok) throw new Error('Subscription unavailable');
      const { id } = z.object({ id: z.uuid() }).parse(await response.json());
      try {
        localStorage.setItem(installationStorageKey, id);
      } catch {
        /* Push can still display in the system. */
      }
      finishSelection('push', trigger);
      setStatus(notificationCopy.enabled);
    } catch {
      setStatus(notificationCopy.denied);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function enable(trigger: HTMLButtonElement) {
    if (busy.current || !prepared) return;
    try {
      const state = { ...device(), permission: permission(), ready: true };
      if (!canStartPush(state)) return;
      if (
        prepared.existing &&
        !matchesApplicationKey(
          prepared.key,
          prepared.existing.options.applicationServerKey,
        )
      ) {
        busy.current = true;
        setPending(true);
        void prepared.existing
          .unsubscribe()
          .then((removed) => {
            if (!removed) throw new Error('Subscription unavailable');
            setPrepared({ ...prepared, existing: null });
          })
          .catch(() => {
            setStatus(notificationCopy.denied);
          })
          .finally(() => {
            busy.current = false;
            setPending(false);
          });
        return;
      }
      const request = subscribeFromTap(
        state,
        prepared.manager,
        prepared.key,
        prepared.existing,
      );
      if (!request) return;
      busy.current = true;
      setPending(true);
      void savePush(request, trigger);
    } catch {
      setStatus(notificationCopy.denied);
    }
  }

  async function selectEmail(trigger: HTMLButtonElement) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const response = await fetch('/api/notifications/channel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: 'email' }),
      });
      if (!response.ok) throw new Error('Email unavailable');
      finishSelection('email', trigger);
      setStatus(setupCopy.emailToast);
    } catch {
      setStatus(setupCopy.emailUnavailable);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const ready =
    prepared &&
    canStartPush({
      iphone: true,
      standalone: true,
      permission: permission(),
      ready: true,
    });
  return (
    <section className="notification-setup" aria-label={setupCopy.sectionLabel}>
      <p className="notification-setup-lead">{setupCopy.lead}</p>
      <ul className="notification-setup-steps">
        <li>{setupCopy.stepOne}</li>
        <li>
          {channel === 'push'
            ? setupCopy.pushEnabled
            : channel === 'email'
              ? setupCopy.emailEnabled
              : setupCopy.enable}
        </li>
      </ul>
      <p className="onboarding-note">{setupCopy.installTip}</p>
      {!selectionComplete && ready && (
        <button
          type="button"
          className="onboarding-button"
          onClick={(event) => {
            enable(event.currentTarget);
          }}
          aria-disabled={pending}
        >
          {setupCopy.enable}
        </button>
      )}
      {channel === 'off' && emailAvailable && (
        <button
          type="button"
          className="onboarding-link"
          onClick={(event) => void selectEmail(event.currentTarget)}
          aria-disabled={pending}
        >
          {setupCopy.email}
        </button>
      )}
      {status && (
        <p role="status" className="onboarding-note">
          {status}
        </p>
      )}
      <p className="onboarding-note">{setupCopy.settingsNote}</p>
      <Link
        ref={calendarLink}
        className="onboarding-button"
        href="/calendar"
        prefetch={false}
      >
        {setupCopy.open}
      </Link>
    </section>
  );
}
