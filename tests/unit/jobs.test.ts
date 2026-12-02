import { describe, expect, it, vi } from 'vitest';
import { runJob } from '../../src/jobs/run';
import { createLogger } from '../../src/server/logging';

function fixture() {
  const lines: string[] = [];
  return {
    lines,
    ready: vi.fn(() => Promise.resolve()),
    fetch: vi.fn(() => Promise.resolve(true)),
    dispatch: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    log: createLogger({
      write: (line) => {
        lines.push(line);
      },
    }),
    newRunId: () => 'ad9bb24e-2e19-4ae3-863c-90b7ee842d6c',
  };
}

describe('runJob', () => {
  it.each([
    ['fetch', [], 'normal'],
    ['fetch', ['--silent'], 'silent'],
    ['dispatch', [], 'normal'],
  ] as const)('runs %s %s and closes the pool', async (kind, args, mode) => {
    const deps = fixture();
    expect(await runJob(kind, args, deps)).toBe(0);
    expect(deps.ready).toHaveBeenCalledOnce();
    if (kind === 'fetch')
      expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(mode);
    else expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.close).toHaveBeenCalledOnce();
    expect(deps.lines.map((line) => JSON.parse(line))).toMatchObject([
      { event: 'job.started', job: kind, runId: deps.newRunId(), mode },
      {
        event: 'job.finished',
        job: kind,
        runId: deps.newRunId(),
        mode,
        database: 'ready',
        timeZone: 'Asia/Riyadh',
      },
    ]);
  });

  it('closes after a failed probe and does not log the raw error', async () => {
    const deps = fixture();
    deps.ready.mockRejectedValueOnce(new Error('private-fixture'));
    expect(await runJob('fetch', [], deps)).toBe(1);
    expect(deps.close).toHaveBeenCalledOnce();
    expect(deps.lines.join('')).not.toContain('private-fixture');
    expect(deps.lines.map((line) => JSON.parse(line))).toMatchObject([
      { event: 'job.started', runId: deps.newRunId() },
      {
        event: 'job.failed',
        runId: deps.newRunId(),
        database: 'unready',
        kind: 'unexpected',
      },
    ]);
  });

  it('fails if pool closure fails', async () => {
    const deps = fixture();
    deps.close.mockRejectedValueOnce(new Error('private-close-fixture'));
    expect(await runJob('dispatch', [], deps)).toBe(1);
    expect(deps.lines.join('')).not.toContain('private-close-fixture');
  });

  it.each([
    ['dispatch', ['--silent']],
    ['dispatch', ['--claim-only']],
    ['fetch', ['--unknown']],
    ['fetch', ['--silent', '--silent']],
    ['fetch', ['--claim-only', '--silent']],
  ] as const)('rejects flags for %s %s before probing', async (kind, args) => {
    const deps = fixture();
    expect(await runJob(kind, args, deps)).toBe(2);
    expect(deps.ready).not.toHaveBeenCalled();
    expect(deps.close).not.toHaveBeenCalled();
  });

  it('passes the claim-only intent to the fetch runner', async () => {
    const deps = fixture();
    expect(await runJob('fetch', ['--claim-only'], deps)).toBe(0);
    expect(deps.fetch).toHaveBeenCalledExactlyOnceWith('claim-only');
  });
});
