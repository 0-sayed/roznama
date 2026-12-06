import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { onboardingCopy as copy } from '../../src/modules/preferences/onboarding-copy';
import {
  defaultChoices,
  type Choices,
} from '../../src/modules/preferences/choices';
import { saveChoices } from '../../src/modules/preferences/repository';
import { riyadhDay } from '../../src/modules/sources/dates';
import { getDb } from '../../src/server/db/client';
import { preferences, users } from '../../src/server/db/schema';
import { assertSafeTestDatabaseUrl } from '../../src/server/db/test-safety';
import { seedCalendar, type CalendarScenario } from '../fixtures/calendar/seed';

export async function fixture(origin: string, path: string, input: unknown) {
  const base = new URL(origin);
  const evidence =
    process.env.T001_EVIDENCE_DIR ?? '/tmp/roznama-t001-evidence';
  const { port, key } = z
    .object({ port: z.number(), key: z.string() })
    .parse(
      JSON.parse(
        await readFile(
          join(evidence, 'fixtures-' + base.port + '.json'),
          'utf8',
        ),
      ),
    );
  const response = await fetch('http://127.0.0.1:' + String(port) + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-fixture-key': key },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error('Onboarding fixture request failed');
  return (await response.json()) as unknown;
}

export async function issue(page: Page, address: string) {
  const input = page.getByRole('textbox', { name: copy.signin.email });
  await input.fill(address);
  await page.getByRole('button', { name: copy.signin.sendCode }).click();
  const code = page.getByRole('textbox', { name: copy.signin.code });
  await expect(code).toBeFocused();
  return code;
}

export async function submitCode(page: Page, origin: string, address: string) {
  const { otp } = z
    .object({ otp: z.string() })
    .parse(await fixture(origin, '/smtp/code', { email: address }));
  await page.getByRole('textbox', { name: copy.signin.code }).fill(otp);
  await page.getByRole('button', { name: copy.signin.submitCode }).click();
  await expect(
    page.getByRole('heading', { name: 'اختيارات روزنامتك' }),
  ).toBeVisible();
  expect(page.url()).not.toContain(address);
}

function testDb() {
  return getDb(
    assertSafeTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    ),
  );
}

export async function signInForCalendar(
  page: Page,
  { baseURL, email }: { baseURL: string; email: string },
) {
  const fixtureIp =
    'fd00:' +
    randomBytes(14)
      .toString('hex')
      .replace(/(.{4})(?=.)/g, '$1:');
  await page.setExtraHTTPHeaders({ 'x-roznama-client-ip': fixtureIp });
  await page.goto('/sign-in');
  await issue(page, email);
  await submitCode(page, baseURL, email);
}

async function accountId(email: string) {
  const [account] = await testDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (!account) throw new Error('Fixture did not create an account');
  return account.id;
}

export async function setCalendarChoices(email: string, choices: Choices) {
  await saveChoices(testDb(), await accountId(email), choices);
}

export async function calendarPreferences(email: string) {
  const [row] = await testDb()
    .select()
    .from(preferences)
    .where(eq(preferences.userId, await accountId(email)));
  return row;
}

export async function removeCalendarUser(email: string) {
  await testDb().delete(users).where(eq(users.email, email));
}

export function browserCalendarChoices(): Choices {
  return {
    ...defaultChoices(),
    gazette: { mode: 'selected', ids: ['memorandums-of-understanding'] },
    consultation: { mode: 'selected', ids: [19] },
  };
}

export async function seedCalendarBrowser(
  scenario: CalendarScenario,
  now = new Date(),
  demoTitles?: Readonly<Record<string, string>>,
) {
  return seedCalendar(testDb(), {
    scenario,
    now,
    demoTitles,
    today: riyadhDay(now),
    classification: {
      gazette: 'memorandums-of-understanding',
      consultation: '19',
    },
  });
}

export async function blockExternalBrowserRequests(
  context: BrowserContext,
  origin: string,
  onBlock?: (url: string) => void,
) {
  await context.route('**/*', async (route) => {
    const { href, origin: requestOrigin } = new URL(route.request().url());
    if (requestOrigin === origin) await route.continue();
    else {
      onBlock?.(href);
      await route.abort();
    }
  });
}
