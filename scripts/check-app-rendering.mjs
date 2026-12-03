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
  ['/_global-error', '/manifest.webmanifest'],
  'Prerendered routes changed. Review the root theme rendering policy in T008.',
);
console.log('App rendering check passed (2 prerendered routes).');
