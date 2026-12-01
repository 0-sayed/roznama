import { execFileSync } from 'node:child_process';
import { beforeAll, expect, it } from 'vitest';
import { runPackagedScenario } from '../fixtures/reminders/packaged-dispatch';
import { installSourceDatabaseHooks } from './helpers/source-db';

installSourceDatabaseHooks();
beforeAll(() => execFileSync('pnpm', ['build:jobs'], { stdio: 'pipe' }));
it('replaces a deadline before the exact packaged dispatcher delivers one change and one revised reminder', async () => {
  const transcript = await runPackagedScenario();
  expect(transcript).toMatchObject({
    changeMessages: 1,
    reminderMessages: 1,
    unexpectedMessages: 0,
    staleState: 'superseded',
    revisedState: 'accepted',
    linksMatched: true,
  });
}, 30_000);
