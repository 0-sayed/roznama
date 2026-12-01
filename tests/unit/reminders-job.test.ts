import { describe, expect, it, vi } from 'vitest';
import { runJob } from '../../src/jobs/run';

describe('dispatch job', () => {
  const deps = () => ({
    ready: vi.fn().mockResolvedValue(undefined),
    fetch: vi.fn().mockResolvedValue(true),
    dispatch: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    newRunId: () => 'test-run',
    log: { info: vi.fn(), error: vi.fn() },
  });
  it('runs dispatch after readiness and closes on success', async () => {
    const services = deps();
    expect(await runJob('dispatch', [], services)).toBe(0);
    expect(services.dispatch).toHaveBeenCalledOnce();
    expect(services.fetch).not.toHaveBeenCalled();
    expect(services.close).toHaveBeenCalledOnce();
  });
  it('closes and fails without disclosing provider errors', async () => {
    const services = deps();
    services.dispatch.mockRejectedValueOnce(new Error('private-fixture-value'));
    expect(await runJob('dispatch', [], services)).toBe(1);
    expect(services.close).toHaveBeenCalledOnce();
    expect(JSON.stringify(services.log.error.mock.calls)).not.toContain(
      'private-fixture-value',
    );
  });
});
