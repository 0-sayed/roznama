'use client';

import { PaperPlaneRightIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useState } from 'react';
import { InstallCard } from '../../pwa/ui/install-provider';
import type { Channel } from '../../reminders/contracts';
import { LegalLinks } from '../../legal/legal-links';
import { notificationCopy, setupCopy } from '../../reminders/copy';
import { installationStorageKey } from '../../reminders/ui/foreground-banner';
import {
  pushDevice,
  pushPermission,
  registerPushSubscription,
  saveNotificationChannel,
  sendInstallationTest,
} from '../../reminders/ui/notification-client';
import { PushPermissionNote } from '../../reminders/ui/push-permission-note';
import {
  canStartPush,
  matchesApplicationKey,
  subscribeFromTap,
} from '../../reminders/ui/setup-policy';
import { usePushSetup } from '../../reminders/ui/use-push-setup';
import { consultationSectors, gazetteCategories } from '../../sources/taxonomy';
import { ThemeOptions, ThemeToggle } from '../../theme/controls';
import type { Choices, SourceGroup } from '../choices';
import { leadTimeLabel, onboardingCopy } from '../onboarding-copy';
import { OnboardingShell } from './onboarding-shell';
import { settingsCopy as copy } from './settings-copy';
import {
  DeletionSheet,
  SettingsDialog,
  SubscriptionSheet,
} from './settings-sheets';

function sourceSummary<Id extends number | string>(
  group: SourceGroup<Id>,
  options: readonly { id: Id; label: string }[],
) {
  if (group.mode === 'all') return copy.allSelected;
  const labels = options
    .filter((option) => group.ids.includes(option.id))
    .map(({ label }) => label);
  const firstTwo = labels.slice(0, 2).join(copy.selectionSeparator);
  if (labels.length <= 2) return firstTwo || copy.noneSelected;
  return copy.additionalSelections
    .replace('{firstTwo}', firstTwo)
    .replace('{count}', String(labels.length - 2));
}

function reminderSummary({ effect, close }: Choices) {
  return copy.reminderSummary
    .replace(
      '{effect}',
      effect
        .map((day) => leadTimeLabel(day, false))
        .join(copy.selectionSeparator) || copy.noLeadTimes,
    )
    .replace(
      '{closing}',
      close
        .map((day) => leadTimeLabel(day, true))
        .join(copy.selectionSeparator) || copy.noLeadTimes,
    );
}

export function SettingsView({
  choices,
  email,
  channel: savedChannel,
  publicVapidKey,
  emailAvailable,
  remindersSaved,
  feedAvailable,
  initialSheet,
}: {
  choices: Choices;
  email: string;
  channel: Channel;
  publicVapidKey?: string;
  emailAvailable: boolean;
  remindersSaved: boolean;
  feedAvailable: boolean;
  initialSheet?: 'channel' | 'subscription' | 'delete';
}) {
  const [channel, setChannel] = useState(savedChannel);
  const [sheet, setSheet] = useState<
    'channel' | 'subscription' | 'delete' | null
  >(initialSheet ?? null);
  const { access, prepared, forgetExisting } = usePushSetup(publicVapidKey);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [sheetFeedback, setSheetFeedback] = useState('');
  const [signOutStatus, setSignOutStatus] = useState<
    'idle' | 'pending' | 'error'
  >('idle');

  async function signOut() {
    if (signOutStatus === 'pending') return;
    setSignOutStatus('pending');
    const body = new URLSearchParams({ installationId: '' });
    try {
      body.set(
        'installationId',
        localStorage.getItem(installationStorageKey) ?? '',
      );
    } catch {
      // The server can still use the installation cookie.
    }
    try {
      // Fetch preserves the Origin header under the no-referrer policy.
      const response = await fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        body,
      });
      // The server's 303 is the success signal; the home page status is not.
      if (response.type !== 'opaqueredirect')
        throw new Error('Sign-out failed');
      window.location.assign('/');
    } catch {
      setSignOutStatus('error');
    }
  }

  async function choose(next: Channel) {
    if (busy) return;
    setSheetFeedback('');
    setBusy(true);
    try {
      if (next === 'push') {
        if (!prepared) throw new Error('Push unavailable');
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
          if (!(await prepared.existing.unsubscribe()))
            throw new Error('Subscription unavailable');
          forgetExisting();
          setSheetFeedback(notificationCopy.unavailable);
          return;
        }
        const request = subscribeFromTap(
          state,
          prepared.manager,
          prepared.key,
          prepared.existing,
        );
        if (!request) throw new Error('Push unavailable');
        await registerPushSubscription(request);
        setFeedback(notificationCopy.enabled);
      } else {
        await saveNotificationChannel(next);
        setFeedback(next === 'email' ? setupCopy.emailToast : '');
      }
      setChannel(next);
      changeSheet(null);
    } catch {
      if (next !== 'push') setSheetFeedback(setupCopy.emailUnavailable);
      else if (pushPermission() !== 'denied') {
        setSheetFeedback(notificationCopy.unavailable);
      }
    } finally {
      setBusy(false);
    }
  }

  async function testPush() {
    setBusy(true);
    setFeedback('');
    try {
      const id = localStorage.getItem(installationStorageKey);
      if (!id) throw new Error('Installation unavailable');
      const status = await sendInstallationTest(id, crypto.randomUUID());
      setFeedback(
        status === 'accepted' ? notificationCopy.enabled : copy.retry,
      );
    } catch {
      setFeedback(copy.retry);
    } finally {
      setBusy(false);
    }
  }

  function changeSheet(next: 'channel' | 'subscription' | 'delete' | null) {
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('sheet', next);
    else url.searchParams.delete('sheet');
    window.history.replaceState(null, '', url);
    setSheet(next);
  }

  const rows = [
    {
      name: copy.classification.uq,
      value: sourceSummary(choices.gazette, gazetteCategories),
      href: '/settings/build',
    },
    {
      name: copy.classification.is,
      value: sourceSummary(choices.consultation, consultationSectors),
      href: '/settings/build',
    },
    {
      name: copy.labels.events,
      value:
        choices.events
          .map((type) => onboardingCopy.builder.events.choices[type])
          .join(copy.selectionSeparator) || copy.noneSelected,
      href: '/settings/build',
    },
    {
      name: copy.labels.reminders,
      value: reminderSummary(choices),
      href: '/settings/reminders',
    },
  ];

  return (
    <OnboardingShell
      title={copy.title}
      layout="settings"
      back="/calendar"
      headerAction={<ThemeToggle />}
      actions={
        <>
          {channel === 'push' && (
            <button
              className="onboarding-secondary onboarding-icon-action"
              disabled={busy}
              onClick={() => void testPush()}
            >
              {notificationCopy.test}
              <PaperPlaneRightIcon
                className="send-icon"
                size={18}
                aria-hidden="true"
                focusable="false"
              />
            </button>
          )}
          {feedAvailable && (
            <button
              className="onboarding-secondary"
              onClick={() => {
                changeSheet('subscription');
              }}
            >
              {copy.subscription.entry}
            </button>
          )}
          <button
            className="settings-delete-action"
            onClick={() => {
              changeSheet('delete');
            }}
          >
            {copy.deletion.confirm}
          </button>
        </>
      }
    >
      <div className="settings-overview">
        <div className="settings-rows">
          {rows.map(({ name, value, href }) => (
            <div className="settings-row" key={name}>
              <div className="settings-row-label">
                <span>{name}</span>
                <Link
                  href={href}
                  prefetch={false}
                  aria-label={`${copy.edit} ${name}`}
                >
                  {copy.edit}
                </Link>
              </div>
              <div>{value}</div>
            </div>
          ))}
        </div>
        <div className="settings-rows">
          <div className="settings-row">
            <div className="settings-row-label">
              <span>{copy.labels.channel}</span>
              <button
                aria-label={`${copy.edit} ${copy.labels.channel}`}
                onClick={() => {
                  setSheetFeedback('');
                  changeSheet('channel');
                }}
              >
                {copy.edit}
              </button>
            </div>
            <div>{copy.channels[channel]}</div>
          </div>
          <div className="settings-row">
            <div className="settings-row-label">{copy.labels.account}</div>
            <div dir="ltr" className="settings-account">
              {email}
            </div>
            <div>
              <button
                type="button"
                className="onboarding-secondary"
                onClick={() => void signOut()}
                disabled={signOutStatus === 'pending'}
              >
                {copy.signOut}
              </button>
              {signOutStatus === 'error' && (
                <p role="alert" className="onboarding-error">
                  {copy.signOutFailed}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
      <ThemeOptions />
      <InstallCard />
      <LegalLinks />
      <p className="onboarding-note">{copy.immediateNote}</p>
      {(feedback || remindersSaved) && (
        <p role="status" className="onboarding-note">
          {feedback || copy.remindersSavedToast}
        </p>
      )}
      {sheet === 'delete' && (
        <DeletionSheet
          dismiss={() => {
            changeSheet(null);
          }}
        />
      )}
      {sheet === 'subscription' && feedAvailable && (
        <SubscriptionSheet
          dismiss={() => {
            changeSheet(null);
          }}
        />
      )}
      {sheet === 'channel' && (
        <SettingsDialog
          title={copy.labels.channel}
          dismiss={() => {
            if (!busy) changeSheet(null);
          }}
        >
          {publicVapidKey && (
            <PushPermissionNote access={access} prepared={Boolean(prepared)} />
          )}
          {(['push', 'email', 'off'] as const).map((value) => (
            <button
              key={value}
              className="onboarding-secondary settings-channel"
              aria-pressed={channel === value}
              disabled={
                busy ||
                (value === 'email' && !emailAvailable) ||
                (value === 'push' && (!prepared || access === 'denied'))
              }
              onClick={() => void choose(value)}
            >
              {copy.channels[value]}
            </button>
          ))}
          {sheetFeedback && (
            <p role="alert" className="onboarding-note">
              {sheetFeedback}
            </p>
          )}
          <button
            className="onboarding-secondary"
            disabled={busy}
            onClick={() => {
              changeSheet(null);
            }}
          >
            {copy.close}
          </button>
        </SettingsDialog>
      )}
    </OnboardingShell>
  );
}
