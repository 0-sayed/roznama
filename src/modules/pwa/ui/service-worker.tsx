'use client';

import { useEffect } from 'react';

let registration: Promise<ServiceWorkerRegistration> | undefined;

export function registerServiceWorker() {
  if (!window.isSecureContext || !('serviceWorker' in navigator))
    return undefined;
  registration ??= navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .catch((error: unknown) => {
      registration = undefined;
      throw error;
    });
  return registration;
}

export function ServiceWorker() {
  useEffect(() => {
    void registerServiceWorker()?.catch(() => {
      // Push setup can retry registration when a user opens it.
    });
  }, []);
  return null;
}
