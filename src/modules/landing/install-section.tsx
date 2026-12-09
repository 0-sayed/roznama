'use client';

import {
  type Icon,
  AndroidLogoIcon,
  AppleLogoIcon,
  GoogleChromeLogoIcon,
  DeviceMobileIcon,
  DotsThreeVerticalIcon,
  DownloadSimpleIcon,
  CompassIcon,
} from '@phosphor-icons/react';
import {
  useId,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { safariSteps } from '../pwa/ui/install-sheet';
import { useInstalled } from '../pwa/ui/install-provider';
import { landingCopy } from './copy';

const copy = landingCopy.install;
const devices = ['ios', 'android'] as const;
type Device = (typeof devices)[number];
const tabIcons = { ios: AppleLogoIcon, android: AndroidLogoIcon };

const steps: Record<Device, readonly (readonly [Icon, string])[]> = {
  ios: [[CompassIcon, copy.ios.open], ...safariSteps],
  android: [
    [GoogleChromeLogoIcon, copy.android.steps[0]],
    [DotsThreeVerticalIcon, copy.android.steps[1]],
    [DownloadSimpleIcon, copy.android.steps[2]],
    [DeviceMobileIcon, copy.android.steps[3]],
  ],
};

const ignore = () => () => undefined;
const visitorDevice = (): Device =>
  /\bAndroid\b/u.test(navigator.userAgent) ? 'android' : 'ios';

export function InstallSection() {
  const detected = useSyncExternalStore(
    ignore,
    visitorDevice,
    () => 'ios' as const,
  );
  const [choice, setChoice] = useState<Device | null>(null);
  const installed = useInstalled();
  const id = useId();
  const active = choice ?? detected;
  if (installed) return null;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = active === 'ios' ? 'android' : 'ios';
    const target =
      event.key === 'Home' ? 'ios' : event.key === 'End' ? 'android' : next;
    setChoice(target);
    document.getElementById(`${id}-${target}-tab`)?.focus();
  }

  return (
    <section
      className="landing-section landing-install"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>{copy.title}</h2>
      <p>{copy.lead}</p>
      <div className="landing-install-card">
        <div
          className="landing-install-tabs"
          role="tablist"
          aria-label={copy.tabs}
        >
          {devices.map((device) => {
            const TabIcon = tabIcons[device];
            return (
              <button
                key={device}
                id={`${id}-${device}-tab`}
                type="button"
                role="tab"
                aria-selected={active === device}
                aria-controls={`${id}-${device}-panel`}
                tabIndex={active === device ? 0 : -1}
                onClick={() => {
                  setChoice(device);
                }}
                onKeyDown={onKeyDown}
              >
                <TabIcon
                  aria-hidden="true"
                  focusable="false"
                  size={20}
                  weight="fill"
                />
                {copy[device].tab}
              </button>
            );
          })}
        </div>
        {devices.map((device) => (
          <div
            key={device}
            id={`${id}-${device}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-${device}-tab`}
            hidden={active !== device}
          >
            <ol className="install-steps install-steps-illustrated">
              {steps[device].map(([Icon, text]) => (
                <li key={text}>
                  <Icon aria-hidden="true" focusable="false" size={24} />
                  <span>{text}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
        <p className="landing-install-note">{copy.note}</p>
      </div>
    </section>
  );
}
