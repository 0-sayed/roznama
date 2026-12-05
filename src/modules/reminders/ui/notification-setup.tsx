'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { InstallCard } from '../../pwa/ui/install-provider';
import type { Channel } from '../contracts';
import { notificationCopy, setupCopy } from '../copy';
import {
  pushDevice,
  pushPermission,
  registerPushSubscription,
  saveNotificationChannel,
} from './notification-client';
import { PushPermissionNote } from './push-permission-note';
import {
  canStartPush,
  matchesApplicationKey,
  subscribeFromTap,
} from './setup-policy';
import { usePushSetup } from './use-push-setup';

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
  const { access, prepared, forgetExisting } = usePushSetup(publicVapidKey);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const calendarLink = useRef<HTMLAnchorElement>(null);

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
      await registerPushSubscription(request);
      finishSelection('push', trigger);
      setStatus(notificationCopy.enabled);
    } catch {
      if (pushPermission() !== 'denied')
        setStatus(notificationCopy.unavailable);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function enable(trigger: HTMLButtonElement) {
    if (busy.current || !prepared) return;
    setStatus('');
    try {
      const state = {
        ...pushDevice(),
        permission: pushPermission(),
        ready: true,
      };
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
            forgetExisting();
            setStatus(notificationCopy.unavailable);
          })
          .catch(() => {
            setStatus(notificationCopy.unavailable);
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
      if (pushPermission() !== 'denied')
        setStatus(notificationCopy.unavailable);
    }
  }

  async function selectEmail(trigger: HTMLButtonElement) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await saveNotificationChannel('email');
      finishSelection('email', trigger);
      setStatus(setupCopy.emailToast);
    } catch {
      setStatus(setupCopy.emailUnavailable);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const ready = Boolean(prepared) && access !== 'denied';
  return (
    <section className="notification-setup" aria-label={setupCopy.sectionLabel}>
      <p className="notification-setup-lead">{setupCopy.lead}</p>
      {channel !== 'off' && (
        <ul className="notification-setup-steps">
          <li>
            {channel === 'push'
              ? setupCopy.pushEnabled
              : setupCopy.emailEnabled}
          </li>
        </ul>
      )}
      <InstallCard />
      {!selectionComplete && publicVapidKey && (
        <PushPermissionNote access={access} prepared={Boolean(prepared)} />
      )}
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
      {!selectionComplete &&
        emailAvailable &&
        (channel === 'off' || (channel === 'push' && !ready)) && (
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
