import { spawnSync } from 'node:child_process';

const result = spawnSync(
  'pnpm',
  [
    'test:e2e',
    'tests/e2e/t011-capture.spec.ts',
    '--project=chromium-desktop',
    '--retries=0',
  ],
  {
    env: {
      ...process.env,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      ROZNAMA_FIXTURE_CLOCK: '2026-12-06T09:00:00+03:00',
      T011_CAPTURE: '1',
    },
    stdio: 'inherit',
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
