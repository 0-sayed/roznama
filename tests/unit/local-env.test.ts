import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveLocalEnv } from '../../scripts/local-env.mjs';

describe('resolveLocalEnv', () => {
  it('derives default origins and database URLs', () => {
    expect(resolveLocalEnv({}).APP_ORIGIN).toBe('http://127.0.0.1:3061');
    expect(resolveLocalEnv({ APP_PORT: '4061' }).BETTER_AUTH_URL).toBe(
      'http://127.0.0.1:4061',
    );
    expect(resolveLocalEnv({}).DATABASE_URL).toBe(
      'postgresql://127.0.0.1:15454/roznama',
    );
  });

  it('derives the app origin and both database URLs in an isolated worktree', () => {
    expect(
      resolveLocalEnv({
        APP_ORIGIN: '',
        BETTER_AUTH_URL: '',
        APP_PORT: '',
        POSTGRES_PORT: '35464',
        TEST_POSTGRES_PORT: '35465',
      }),
    ).toMatchObject({
      APP_PORT: '23071',
      APP_ORIGIN: 'http://127.0.0.1:23071',
      BETTER_AUTH_URL: 'http://127.0.0.1:23071',
      DATABASE_URL: 'postgresql://127.0.0.1:35464/roznama',
      TEST_DATABASE_URL: 'postgresql://127.0.0.1:35465/roznama_test',
    });
  });

  it.each([
    ['5432', '15455', '3061'],
    ['3061', '3062', '3063'],
    ['15454', '3061', '3062'],
  ])(
    'chooses an available default with database ports %s and %s',
    (pg, testPg, app) => {
      const env = resolveLocalEnv({
        POSTGRES_PORT: pg,
        TEST_POSTGRES_PORT: testPg,
      });
      expect(env.APP_PORT).toBe(app);
      expect(env.APP_ORIGIN).toBe('http://127.0.0.1:' + app);
    },
  );

  it('rejects invalid or colliding ports', () => {
    expect(() => resolveLocalEnv({ APP_PORT: '0' })).toThrow('APP_PORT');
    expect(() => resolveLocalEnv({ APP_PORT: '15454' })).toThrow('distinct');
    expect(() => resolveLocalEnv({ TEST_POSTGRES_PORT: '15454' })).toThrow(
      'distinct',
    );
  });

  it('preserves explicit origins and database credentials from its input', () => {
    expect(
      resolveLocalEnv({
        APP_ORIGIN: 'https://example.test',
        BETTER_AUTH_URL: 'https://example.test',
        DATABASE_URL: 'postgresql://db:5432/roznama',
        PGUSER: 'fixture-user',
      }),
    ).toMatchObject({
      APP_ORIGIN: 'https://example.test',
      BETTER_AUTH_URL: 'https://example.test',
      DATABASE_URL: 'postgresql://db:5432/roznama',
      PGUSER: 'fixture-user',
    });
  });
});

describe('local Node launcher', () => {
  const launcher = fileURLToPath(
    new URL('../../scripts/with-local-env.mjs', import.meta.url),
  );
  const launch = (source: string) =>
    spawnSync(process.execPath, [launcher, '-e', source], {
      env: { NODE_ENV: 'test', TZ: 'UTC' },
      encoding: 'utf8',
      timeout: 5000,
    });

  it.each([
    ['SIGKILL', 137],
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ])('reports %s as exit code %i', (signal, code) => {
    expect(launch(`process.kill(process.pid, '${signal}')`).status).toBe(code);
  });

  it('preserves an ordinary child exit code', () => {
    expect(launch('process.exitCode = 7').status).toBe(7);
  });

  it('runs child commands in Riyadh even with inherited UTC', () => {
    const child = launch('console.log(process.env.TZ)');
    expect(child.status).toBe(0);
    expect(child.stdout.trim()).toBe('Asia/Riyadh');
  });
});
