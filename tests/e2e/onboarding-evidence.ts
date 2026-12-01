import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';

export async function captureOnboarding(
  page: Page,
  test: TestInfo,
  name: string,
) {
  const root = process.env.T001_EVIDENCE_DIR;
  if (!root) return;
  const output = join(root, 'screenshots', test.project.name);
  await mkdir(output, { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: join(output, name + '.png'),
    animations: 'disabled',
    scale: 'css',
  });
}
