import { resolveLocalEnv } from './local-env.mjs';
import { assertSafeTestDatabaseUrl } from '../src/server/db/test-safety';

const env = resolveLocalEnv(process.env);
const url = new URL(
  assertSafeTestDatabaseUrl(env.TEST_DATABASE_URL, env.DATABASE_URL),
);
if (url.hostname !== '127.0.0.1' || !url.port) {
  throw new Error('Expected a dedicated IPv4 loopback test database');
}
console.log(url.port);
