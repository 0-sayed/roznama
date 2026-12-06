import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { writeReminderChannel } from '../../../src/modules/preferences/writes';
import {
  startAttempt,
  recordAttempt,
} from '../../../src/modules/reminders/dispatch';
import { lockDeliveryWrites } from '../../../src/modules/reminders/gate';
import { registerPush } from '../../../src/modules/reminders/subscriptions';
import { getDb } from '../../../src/server/db/client';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety';
import { pushSubscriptions, users } from '../../../src/server/db/schema';

declare global {
  interface Window {
    roznamaPushFixture?: {
      calls: number;
      registrations: string[];
      setPermission: (value: NotificationPermission) => void;
    };
  }
}

function credentials() {
  return {
    endpoint: 'https://web.push.apple.com/fixture-' + randomUUID(),
    keys: {
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
    expirationTime: null,
  };
}

export function simulatePush(
  page: Page,
  {
    installed,
    allow,
    device,
    supported = true,
  }: {
    installed: boolean;
    allow: boolean;
    device?: 'android' | 'ipad';
    supported?: boolean;
  },
) {
  return page.addInitScript(
    ({ installed, allow, device, supported, subscription }) => {
      let permission: NotificationPermission = 'default';
      const state = {
        calls: 0,
        registrations: [] as string[],
        setPermission: (value: NotificationPermission) => {
          permission = value;
        },
      };
      window.roznamaPushFixture = state;
      if (device === 'android') {
        Object.defineProperty(navigator, 'userAgent', {
          value:
            'Mozilla/5.0 (Linux; Android 15) Chrome/145.0 Mobile Safari/537.36',
        });
      }
      if (device === 'ipad') {
        Object.defineProperty(navigator, 'userAgent', {
          value:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/26.0 Safari/605.1.15',
        });
        Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
      }
      Object.defineProperty(navigator, 'standalone', {
        configurable: true,
        get: () => installed,
      });
      Object.defineProperty(window, 'Notification', {
        configurable: true,
        value: Object.defineProperty(() => undefined, 'permission', {
          get: () => permission,
        }),
      });
      Object.defineProperty(window, 'PushManager', {
        configurable: true,
        value: supported ? () => undefined : undefined,
      });
      const pushManager = {
        getSubscription: () => Promise.resolve(null),
        subscribe: () => {
          state.calls++;
          if (allow || permission === 'granted') {
            permission = 'granted';
            return Promise.resolve({ toJSON: () => subscription });
          }
          permission = 'denied';
          return Promise.reject(
            new DOMException('Fixture permission denied', 'NotAllowedError'),
          );
        },
      };
      Object.defineProperty(navigator.serviceWorker, 'register', {
        value: (path: string) => {
          state.registrations.push(path);
          return Promise.resolve({ active: {}, pushManager });
        },
      });
    },
    {
      installed,
      allow,
      device,
      supported,
      subscription: credentials(),
    },
  );
}

export function setPushPermission(page: Page, value: NotificationPermission) {
  return page.evaluate((permission) => {
    const fixture = window.roznamaPushFixture;
    if (!fixture) throw new Error('Missing browser push fixture');
    fixture.setPermission(permission);
    window.dispatchEvent(new Event('focus'));
  }, value);
}

export function workerRegistrations(page: Page) {
  return page.evaluate(() => window.roznamaPushFixture?.registrations ?? []);
}

export function pushCalls(page: Page) {
  return page.evaluate(() => window.roznamaPushFixture?.calls ?? 0);
}

function db() {
  return getDb(
    assertSafeTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    ),
  );
}
export async function simulatedInstallation(email: string) {
  const database = db();
  const [account] = await database
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (!account) throw new Error('Missing browser fixture account');
  return database.transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    const input = credentials();
    const now = new Date();
    const installation = await registerPush(
      tx,
      account.id,
      { endpoint: input.endpoint, expiresAt: null, ...input.keys },
      now,
    );
    await writeReminderChannel(tx, account.id, 'push', now);
    return installation.id;
  });
}
export async function installationIsActive(id: string) {
  const [installation] = await db()
    .select({ active: pushSubscriptions.active })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.id, id));
  return installation?.active;
}

export async function simulatedAcceptance(id: string, eventId: string) {
  await db().transaction(async (tx) => {
    await lockDeliveryWrites(tx);
    const [installation] = await tx
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id));
    if (!installation) throw new Error('Missing browser fixture installation');
    const now = new Date();
    const attempt = await startAttempt(tx, {
      parent: { testRequestId: randomUUID() },
      userId: installation.userId,
      installation,
      ordinal: 1,
      now,
      target: {
        eventId,
        title: 'روزنامة الأنظمة السعودية',
        body: 'تغيّر الموعد: موعد استطلاع تجريبي',
      },
    });
    await recordAttempt(
      tx,
      attempt,
      { state: 'accepted', code: 'push_accepted' },
      now,
    );
  });
}
