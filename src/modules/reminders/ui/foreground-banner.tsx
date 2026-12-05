'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { brandAssetUrl } from '../../brand/asset-url';
import { notificationCopy } from '../copy';

export const installationStorageKey = 'roznama:push-installation';
const foregroundItem = z.object({
  id: z.string(),
  absoluteHref: z.url(),
  title: z.string(),
  body: z.string(),
});
const foregroundResponse = z.object({
  items: z.array(foregroundItem),
  cursor: z.string(),
});

export function ForegroundBanner({
  after,
  push,
}: {
  after: string;
  push: boolean;
}) {
  const [item, show] = useState<z.infer<typeof foregroundItem> | null>(null);
  useEffect(() => {
    if (!push) return;
    let installation: string | null;
    try {
      installation = localStorage.getItem(installationStorageKey);
    } catch {
      return;
    }
    if (!installation) return;
    const installationId = installation;
    const controller = new AbortController();
    let cursor = after;
    let busy = false;
    let seen: string | undefined;
    let lastRequest = 0;
    async function poll() {
      if (
        controller.signal.aborted ||
        document.visibilityState !== 'visible' ||
        busy ||
        (lastRequest && Date.now() - lastRequest < 15_000)
      )
        return;
      busy = true;
      lastRequest = Date.now();
      const timeout = new AbortController();
      const cancel = () => {
        timeout.abort();
      };
      controller.signal.addEventListener('abort', cancel, { once: true });
      const deadline = window.setTimeout(cancel, 10_000);
      try {
        if (localStorage.getItem(installationStorageKey) !== installation) {
          show(null);
          controller.abort();
          return;
        }
        const params = new URLSearchParams({
          installationId,
          after: cursor,
        });
        const response = await fetch(
          '/api/notifications/foreground?' + params.toString(),
          { signal: timeout.signal, cache: 'no-store' },
        );
        if (response.status === 403) {
          show(null);
          controller.abort();
          return;
        }
        if (!response.ok) return;
        const data = foregroundResponse.parse(await response.json());
        if (timeout.signal.aborted) return;
        cursor = data.cursor;
        const latest = data.items.at(-1);
        if (latest && latest.id !== seen) {
          seen = latest.id;
          show(latest);
        }
      } catch {
        /* A later visible poll can read from the same cursor. */
      } finally {
        window.clearTimeout(deadline);
        controller.signal.removeEventListener('abort', cancel);
        busy = false;
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 15_000);
    const onVisibility = () => {
      void poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [after, push]);
  const href = item ? new URL(item.absoluteHref) : null;
  return (
    <div aria-live="polite">
      {push && item && href?.origin === window.location.origin && (
        <Link
          href={href.pathname}
          className="notification-banner"
          aria-label={item.body}
          prefetch={false}
        >
          <span className="notification-banner-icon" aria-hidden="true">
            <Image
              src={brandAssetUrl('/icons/roznama-192.png')}
              alt=""
              width="36"
              height="36"
              unoptimized
            />
          </span>
          <span className="notification-banner-content">
            <span className="notification-banner-heading">
              {notificationCopy.brand}
              <span>{notificationCopy.now}</span>
            </span>
            <span className="notification-banner-text">{item.body}</span>
          </span>
        </Link>
      )}
    </div>
  );
}
