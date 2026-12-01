import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabaseUrl } from '../../src/server/db/test-safety';

const app = 'postgresql://127.0.0.1:15454/roznama';
const isolated = 'postgresql://127.0.0.1:15455/roznama_test';

describe('assertSafeTestDatabaseUrl', () => {
  it('requires both URLs', () => {
    expect(() => assertSafeTestDatabaseUrl(undefined, app)).toThrow(
      'TEST_DATABASE_URL',
    );
    expect(() => assertSafeTestDatabaseUrl(isolated, undefined)).toThrow(
      'DATABASE_URL',
    );
  });

  it('refuses the app database even through another hostname', () => {
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://localhost:15454/roznama', app),
    ).toThrow('roznama_test');
    expect(() =>
      assertSafeTestDatabaseUrl(
        isolated,
        'postgresql://localhost:5432/roznama_test',
      ),
    ).toThrow('distinct');
  });

  it('refuses query overrides and fragments', () => {
    expect(() =>
      assertSafeTestDatabaseUrl(isolated + '?database=roznama', app),
    ).toThrow('options');
    expect(() => assertSafeTestDatabaseUrl(isolated + '#test', app)).toThrow(
      'options',
    );
    expect(() =>
      assertSafeTestDatabaseUrl(isolated, app + '?database=roznama_test'),
    ).toThrow('override');
  });

  it('accepts the isolated database', () => {
    expect(assertSafeTestDatabaseUrl(isolated, app)).toBe(isolated);
  });
});
