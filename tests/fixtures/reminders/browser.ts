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
  { installed, allow }: { installed: boolean; allow: boolean },
) {
  return page.addInitScript(
    ({ installed, allow, subscription }) => {
      let permission: NotificationPermission = 'default';
      const state = { calls: 0 };
      Object.defineProperty(window, 'roznamaPushFixture', { value: state });
      Object.defineProperty(navigator, 'standalone', {
        configurable: true,
        get: () => installed,
      });
      Object.defineProperty(window, 'Notification', {
        configurable: true,
        value: {
          get permission() {
            return permission;
          },
        },
      });
      Object.defineProperty(window, 'pushManager', {
        configurable: true,
        value: {
          getSubscription: () => Promise.resolve(null),
          subscribe: () => {
            state.calls++;
            permission = allow ? 'granted' : 'denied';
            if (!allow)
              return Promise.reject(
                new DOMException(
                  'Fixture permission denied',
                  'NotAllowedError',
                ),
              );
            return Promise.resolve({ toJSON: () => subscription });
          },
        },
      });
    },
    { installed, allow, subscription: credentials() },
  );
}

export function pushCalls(page: Page) {
  return page.evaluate(
    () =>
      (window as Window & { roznamaPushFixture?: { calls: number } })
        .roznamaPushFixture?.calls ?? 0,
  );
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
        title: 'روزنامة الأنظمة',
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
