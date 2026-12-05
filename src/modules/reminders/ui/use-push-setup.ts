import { useEffect, useState, useSyncExternalStore } from 'react';
import { standaloneQuery } from '../../pwa/platform';
import {
  preparePush,
  pushDevice,
  pushPermission,
  type PreparedPush,
} from './notification-client';

export type PushAccess =
  NotificationPermission | 'unsupported' | 'needs-install';

function readPushAccess(): PushAccess {
  const { ios, standalone, supported } = pushDevice();
  if (ios && !standalone) return 'needs-install';
  return supported ? pushPermission() : 'unsupported';
}

function subscribeToAccess(change: () => void) {
  const standalone = window.matchMedia(standaloneQuery);
  standalone.addEventListener('change', change);
  window.addEventListener('focus', change);
  document.addEventListener('visibilitychange', change);
  return () => {
    standalone.removeEventListener('change', change);
    window.removeEventListener('focus', change);
    document.removeEventListener('visibilitychange', change);
  };
}

export function usePushSetup(publicKey: string | null | undefined) {
  const access = useSyncExternalStore(
    subscribeToAccess,
    readPushAccess,
    (): PushAccess => 'unsupported',
  );
  const eligible = access !== 'needs-install' && access !== 'unsupported';
  const [result, setResult] = useState<{
    key: string;
    prepared: PreparedPush;
  }>();

  useEffect(() => {
    if (!publicKey || !eligible) return;
    let active = true;
    void preparePush(publicKey).then(
      (prepared) => {
        if (active)
          setResult(prepared ? { key: publicKey, prepared } : undefined);
      },
      () => {
        if (active) setResult(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [publicKey, eligible]);

  const prepared =
    eligible && result?.key === publicKey ? result?.prepared : undefined;

  function forgetExisting() {
    setResult((current) =>
      current && current.prepared === prepared
        ? { ...current, prepared: { ...current.prepared, existing: null } }
        : current,
    );
  }

  return { access, prepared, forgetExisting };
}
