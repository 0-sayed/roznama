function databaseUrl(value: string | undefined, key: string): URL {
  const url = value && URL.parse(value);
  if (
    !url ||
    !url.hostname ||
    url.pathname.length < 2 ||
    !['postgresql:', 'postgres:'].includes(url.protocol)
  ) {
    throw new Error(`A valid ${key} is required`);
  }
  return url;
}

export function assertSafeTestDatabaseUrl(
  testUrl: string | undefined,
  appUrl: string | undefined,
): string {
  const test = databaseUrl(testUrl, 'TEST_DATABASE_URL');
  const app = databaseUrl(appUrl, 'DATABASE_URL');
  if (test.search || test.hash)
    throw new Error(
      'TEST_DATABASE_URL cannot have query options or a fragment',
    );
  if (app.searchParams.has('database'))
    throw new Error('DATABASE_URL cannot override the database name');
  const testName = decodeURIComponent(test.pathname);
  if (testName !== '/roznama_test')
    throw new Error('TEST_DATABASE_URL must select roznama_test');
  if (testName === decodeURIComponent(app.pathname))
    throw new Error('Test and app database names must be distinct');
  return test.href;
}
