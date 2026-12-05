import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('tracks the PWA redesign and lists it as runnable while pending', () => {
  const tasks = readFileSync('planning/roadmap/tasks.md', 'utf8');
  const task =
    /^\|\s*\[([ xX])\]\s*\|\s*110\s*\|\s*`T010` - PWA redesign\s*\|\s*L\s*\|\s*`feat\/redesign-pwa`\s*\|\s*T008\s*\|/m.exec(
      tasks,
    );
  expect(task, 'T010 roadmap row').not.toBeNull();

  const result = execFileSync(
    process.execPath,
    ['planning/roadmap/check.mjs', '--dry-run'],
    { encoding: 'utf8' },
  );
  const runnable = result
    .trim()
    .replace(/^Runnable: /u, '')
    .split(', ');
  expect(runnable.includes('T010')).toBe(task?.[1] === ' ');
});
