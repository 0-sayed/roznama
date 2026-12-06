import { spawnSync } from 'node:child_process';

const {
  GOOGLE_CLIENT_ID: _id,
  GOOGLE_CLIENT_SECRET: _secret,
  ...environment
} = process.env;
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
      ...environment,
      ROZNAMA_FIXTURE_CLOCK: '2026-12-06T09:00:00+03:00',
      T011_CAPTURE: '1',
    },
    stdio: 'inherit',
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
