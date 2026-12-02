import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { resolveImpeccable } from '../fixtures/admin/detector.mjs';

it('accepts the configured detector and finds skill-only installations', async () => {
  const home = await mkdtemp(join(tmpdir(), 'roznama-detector-'));
  try {
    expect(await resolveImpeccable(home, '')).toBe('impeccable');
    const skill = join(home, '.codex/skills/impeccable/scripts');
    await mkdir(skill, { recursive: true });
    const binary = join(skill, 'impeccable');
    await writeFile(binary, '', { mode: 0o700 });
    expect(await resolveImpeccable(home, '')).toBe(binary);
    const standalone = join(home, 'impeccable');
    await writeFile(standalone, '', { mode: 0o700 });
    expect(await resolveImpeccable(home, '', home)).toBe(standalone);
    expect(await resolveImpeccable(home, '/fixture/detector')).toBe(
      '/fixture/detector',
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
