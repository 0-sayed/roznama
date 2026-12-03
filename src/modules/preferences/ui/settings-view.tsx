'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Channel } from '../../reminders/contracts';
import { notificationCopy, setupCopy } from '../../reminders/copy';
import { installationStorageKey } from '../../reminders/ui/foreground-banner';
import {
  preparePush,
  pushDevice,
  pushPermission,
  registerPushSubscription,
  saveNotificationChannel,
  sendInstallationTest,
  type PreparedPush,
} from '../../reminders/ui/notification-client';
import {
  matchesApplicationKey,
  subscribeFromTap,
} from '../../reminders/ui/setup-policy';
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
  initialSheet?: 'subscription' | 'delete';
}) {
  const [channel, setChannel] = useState(savedChannel);
  const [sheet, setSheet] = useState<
    'channel' | 'subscription' | 'delete' | null
  >(initialSheet ?? null);
  const [prepared, setPrepared] = useState<PreparedPush | null>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [sheetFeedback, setSheetFeedback] = useState('');

  useEffect(() => {
    if (!publicVapidKey) return;
    let active = true;
    void preparePush(publicVapidKey).then(
      (ready) => {
        if (active) setPrepared(ready);
      },
      () => {
        if (active) setPrepared(null);
      },
    );
    return () => {
      active = false;
    };
  }, [publicVapidKey]);

  async function choose(next: Channel) {
    if (busy) return;
    setSheetFeedback('');
    setBusy(true);
    try {
      if (next === 'push') {
        if (!prepared) throw new Error('Push unavailable');
        if (
          prepared.existing &&
          !matchesApplicationKey(
            prepared.key,
            prepared.existing.options.applicationServerKey,
          )
        ) {
          if (!(await prepared.existing.unsubscribe()))
            throw new Error('Subscription unavailable');
          setPrepared({ ...prepared, existing: null });
          setSheetFeedback(notificationCopy.denied);
          return;
        }
        const request = subscribeFromTap(
          { ...pushDevice(), permission: pushPermission(), ready: true },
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
      setSheet(null);
    } catch {
      setSheetFeedback(
        next === 'push' ? notificationCopy.denied : setupCopy.emailUnavailable,
      );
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

  function changeSheet(next: 'subscription' | 'delete' | null) {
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
      back="/calendar"
      headerAction={<ThemeToggle />}
      actions={
        <>
          {channel === 'push' && (
            <button
              className="onboarding-secondary"
              disabled={busy}
              onClick={() => void testPush()}
            >
              {notificationCopy.test}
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
                setSheet('channel');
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
          <form
            action="/api/auth/sign-out"
            method="post"
            onSubmit={({ currentTarget }) => {
              const field = currentTarget.elements.namedItem('installationId');
              if (!(field instanceof HTMLInputElement)) return;
              try {
                field.value =
                  localStorage.getItem(installationStorageKey) ?? '';
              } catch {
                field.value = '';
              }
            }}
          >
            <input type="hidden" name="installationId" />
            <button type="submit" className="onboarding-secondary">
              {copy.signOut}
            </button>
          </form>
        </div>
      </div>
      <ThemeOptions />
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
            if (!busy) setSheet(null);
          }}
        >
          {(['push', 'email', 'off'] as const).map((value) => (
            <button
              key={value}
              className="onboarding-secondary settings-channel"
              aria-pressed={channel === value}
              disabled={
                busy ||
                (value === 'email' && !emailAvailable) ||
                (value === 'push' && (!publicVapidKey || !prepared))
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
              setSheet(null);
            }}
          >
            {copy.close}
          </button>
        </SettingsDialog>
      )}
    </OnboardingShell>
  );
}
