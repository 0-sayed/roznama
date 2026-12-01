import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

function git(...args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

function install() {
  if (process.env.CI || process.env.LEFTHOOK === '0') return;

  const root = git('rev-parse', '--show-toplevel');
  if (
    root.status !== 0 ||
    resolve(root.stdout.trim()) !==
      fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
  )
    return;

  if (git('config', '--get', 'core.hooksPath').status === 0) {
    console.warn(
      'Existing Git hooks path kept. Run pnpm exec lefthook run pre-commit for a local scan.',
    );
    return;
  }

  const result = spawnSync('pnpm', ['exec', 'lefthook', 'install'], {
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
}

install();
