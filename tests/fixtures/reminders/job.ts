import { runEntrypoint } from '../../../src/jobs/run';
import { assertSafeTestDatabaseUrl } from '../../../src/server/db/test-safety';

for (const name of Object.keys(process.env)) {
  if (name.startsWith('SMTP_') || name.startsWith('VAPID_'))
    Reflect.deleteProperty(process.env, name);
}
process.env.DATABASE_URL = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
);
void runEntrypoint({ kind: 'dispatch' });
