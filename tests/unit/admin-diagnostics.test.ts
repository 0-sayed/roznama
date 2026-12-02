import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { readBackupStatus } from '../../src/modules/admin/backup-status';
import { loadAdminDiagnostics } from '../../src/modules/admin/diagnostics';
import { logger } from '../../src/server/logging';

it('marks a failed read distinctly and logs no private error details', async () => {
  const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  try {
    await expect(
      loadAdminDiagnostics(() => Promise.reject(new Error('private sentinel'))),
    ).resolves.toEqual({ state: 'failed' });
    expect(error).toHaveBeenCalledWith(
      { event: 'admin.diagnostics_failed', kind: 'unexpected' },
      'Admin diagnostics read failed',
    );
    await expect(
      loadAdminDiagnostics(() => Promise.resolve(null)),
    ).resolves.toEqual({
      state: 'available',
      data: null,
    });
  } finally {
    error.mockRestore();
  }
});

it('reports missing, unreadable, malformed and oversized backup status as unavailable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'roznama-backup-status-'));
  const path = join(dir, 'private-status');
  const now = new Date('2026-12-12T03:16:00+03:00');
  try {
    for (const body of [null, 'invalid private status', ' '.repeat(4097)]) {
      if (body !== null) await writeFile(path, body);
      expect(await readBackupStatus(now, path)).toEqual({
        state: 'unavailable',
      });
    }
    expect(await readBackupStatus(now, dir)).toEqual({ state: 'unavailable' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('keeps the last success during a failure and applies the Riyadh cutoff', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'roznama-backup-status-'));
  const path = join(dir, 'status.json');
  const record = {
    version: 1,
    lastAttemptAt: '2026-12-11T23:30:00.000Z',
    lastSuccessAt: '2026-12-10T23:30:00.000Z',
    outcome: 'failed',
    failure: 'copy',
  };
  try {
    await writeFile(path, JSON.stringify(record));
    expect(
      await readBackupStatus(new Date('2026-12-12T03:14:00+03:00'), path),
    ).toMatchObject({
      state: 'available',
      stale: false,
      ...record,
    });
    expect(
      await readBackupStatus(new Date('2026-12-12T03:15:00+03:00'), path),
    ).toMatchObject({
      state: 'available',
      stale: true,
      ...record,
    });
    await writeFile(
      path,
      JSON.stringify({ ...record, path: 'private sentinel' }),
    );
    expect(await readBackupStatus(new Date(), path)).toEqual({
      state: 'unavailable',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
