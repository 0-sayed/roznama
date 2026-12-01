import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const output = new URL('../.env', import.meta.url);
if (!existsSync(output)) {
  const source = readFileSync(
    new URL('../.env.example', import.meta.url),
    'utf8',
  );
  const localEnv = source
    .replace(/^PGUSER=$/m, `PGUSER=r${randomBytes(6).toString('hex')}`)
    .replace(/^PGPASSWORD=$/m, `PGPASSWORD=${randomBytes(24).toString('hex')}`);
  writeFileSync(output, localEnv, { flag: 'wx', mode: 0o600 });
  console.log('Created .env for local PostgreSQL.');
}
