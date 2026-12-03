import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '../../src/app/api/health/route';
import { probeDb } from '@/server/db/client';

vi.mock('@/server/db/client', () => ({ probeDb: vi.fn() }));
vi.mock('@/server/logging', () => import('../../src/server/logging'));
vi.mock('@/server/env/next', () => ({
  getServerEnv: () => ({ databaseUrl: 'fixture' }),
}));

afterEach(() => vi.unstubAllEnvs());

const request = () => new Request('http://127.0.0.1/api/health');
const revision = 'a'.repeat(40);

it('reports the build revision on both readiness outcomes', async () => {
  vi.stubEnv('ROZNAMA_REVISION', revision);
  const ready = await GET(request());
  expect(ready.status).toBe(200);
  expect(await ready.json()).toEqual({
    status: 'ok',
    database: 'ready',
    revision,
  });
  vi.mocked(probeDb).mockRejectedValueOnce(new Error('fixture unavailable'));
  const unavailable = await GET(request());
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({
    status: 'unavailable',
    database: 'unready',
    revision,
  });
});

it('omits unrecognized environment values from the response', async () => {
  vi.stubEnv('ROZNAMA_REVISION', 'fixture private canary');
  expect(await (await GET(request())).json()).toEqual({
    status: 'ok',
    database: 'ready',
    revision: null,
  });
});
