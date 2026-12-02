import { cpSync, readFileSync, writeFileSync } from 'node:fs';

cpSync('.next/static', '.next/standalone/.next/static', { recursive: true });
cpSync('public', '.next/standalone/public', { recursive: true });

const standalone = '.next/standalone/';
const entryPoint = standalone + 'server.js';
const preload = "require('./pilot-robots.mjs');\n";

cpSync('scripts/pilot-robots.mjs', standalone + 'pilot-robots.mjs');
const generatedServer = readFileSync(entryPoint, 'utf8');
if (!generatedServer.startsWith(preload)) {
  writeFileSync(entryPoint, preload + generatedServer);
}
