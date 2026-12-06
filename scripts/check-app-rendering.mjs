import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(
  readFileSync('.next/prerender-manifest.json', 'utf8'),
);
const prerenderedRoutes = [
  ...Object.keys(manifest.routes),
  ...Object.keys(manifest.dynamicRoutes),
].sort();

assert.deepEqual(
  prerenderedRoutes,
  [
    '/_global-error',
    '/_not-found',
    '/build',
    '/manifest.webmanifest',
    '/reminders',
  ],
  'Prerendered routes changed. Review the public and private route boundaries.',
);
console.log(
  `App rendering check passed (${prerenderedRoutes.length} prerendered routes).`,
);
