'use client';

import { useEffect, useState } from 'react';
import { onboardingCopy } from '@/modules/preferences/onboarding-copy';

const deletionNoticeKey = 'roznama:account-deleted';

const noticeLifetimeMs = 10_000;
const noticeFragment = '#deleted=';

export function deletionDestination() {
  try {
    const id = crypto.randomUUID();
    sessionStorage.setItem(
      deletionNoticeKey,
      id + ':' + String(Date.now() + noticeLifetimeMs),
    );
    return '/' + noticeFragment + id;
  } catch {
    return '/';
  }
}

export function DeletionNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const { hash, pathname, search } = window.location;
      if (hash.startsWith(noticeFragment)) {
        window.history.replaceState(
          window.history.state,
          '',
          pathname + search,
        );
      }
      try {
        const saved = sessionStorage.getItem(deletionNoticeKey);
        sessionStorage.removeItem(deletionNoticeKey);
        const [id, expires] = saved?.split(':') ?? [];
        if (
          id &&
          hash === noticeFragment + id &&
          Number(expires) > Date.now()
        ) {
          setVisible(true);
        }
      } catch {
        // The landing still works when tab storage is blocked.
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div role="status">
      {visible && (
        <p className="onboarding-note">{onboardingCopy.home.deletedToast}</p>
      )}
    </div>
  );
}
