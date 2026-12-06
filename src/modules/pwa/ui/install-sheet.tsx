'use client';

import { installedAppName, installTitle } from '../copy';
import {
  AppWindowIcon,
  ExportIcon,
  PlusSquareIcon,
} from '@phosphor-icons/react';
import { useEffect, useId, useRef } from 'react';
import type { InstallPlatform } from '../platform';

const safariSteps = [
  [
    ExportIcon,
    'افتح قائمة ••• واضغط «مشاركة». إذا ظهر زر المشاركة مباشرة، اضغط عليه.',
  ],
  [PlusSquareIcon, 'اختر «إضافة إلى الشاشة الرئيسية».'],
  [AppWindowIcon, 'خلّ «فتح كتطبيق ويب» مفعّل، ثم اضغط «إضافة».'],
] as const;

export function InstallGuide({ platform }: { platform: InstallPlatform }) {
  if (platform === 'external') {
    return (
      <p>
        افتح الرابط في Safari على الآيفون أو Chrome على أندرويد، ثم ثبّت التطبيق.
      </p>
    );
  }
  if (platform === 'chromium') {
    return (
      <>
        <p>ثبّت {installedAppName} من قائمة Chrome.</p>
        <ol className="install-steps">
          <li>افتح قائمة المتصفح (⋮).</li>
          <li>
            اختر «تثبيت التطبيق». على الجوال، قد يظهر الخيار تحت «إضافة إلى
            الشاشة الرئيسية».
          </li>
        </ol>
      </>
    );
  }
  return (
    <ol className="install-steps install-steps-illustrated">
      {safariSteps.map(([Icon, text]) => (
        <li key={text}>
          <Icon aria-hidden="true" focusable="false" size={24} />
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}

export function InstallSheet({
  platform,
  trigger,
  dismiss,
}: {
  platform: InstallPlatform;
  trigger: HTMLButtonElement;
  dismiss: () => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    dialog.showModal();
    closeButton.current?.focus();
    return () => {
      dialog.close();
      if (trigger.isConnected) trigger.focus();
    };
  }, [trigger]);

  return (
    <dialog
      ref={panel}
      className="settings-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <section className="settings-dialog-content">
        <h2 id={titleId}>{installTitle}</h2>
        <InstallGuide platform={platform} />
        <button
          ref={closeButton}
          className="onboarding-secondary"
          type="button"
          onClick={dismiss}
        >
          إغلاق
        </button>
      </section>
    </dialog>
  );
}
