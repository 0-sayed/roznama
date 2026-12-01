import { runEntrypoint } from '../../../src/jobs/run';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety';
import { portalFixtureFetch } from './transport.mjs';

void runEntrypoint({
  kind: 'fetch',
  configure: () => ({
    databaseUrl: assertSafeTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    ),
    userAgent: 'Roznama fixture (fixture@example.test)',
    fetch: portalFixtureFetch,
  }),
});
