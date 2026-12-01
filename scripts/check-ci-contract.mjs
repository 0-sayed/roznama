import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const ci = parse(
  readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'),
);
assert(Object.hasOwn(ci.on, 'pull_request'));
assert.deepEqual(ci.on.push.branches, ['main']);
for (const event of [ci.on.pull_request, ci.on.push]) {
  assert(!event?.paths && !event?.['paths-ignore']);
}
assert.deepEqual(ci.permissions, { contents: 'read' });
assert.equal(ci.concurrency['cancel-in-progress'], true);

const required = ['quality', 'browser-db', 'security-audit', 'image'];
assert.deepEqual(ci.jobs.ci?.needs, required);
assert.equal(ci.jobs.ci.name, 'CI');
assert.equal(ci.jobs.ci.if, 'always()');
assert.equal(ci.jobs['security-audit'].name, 'Security Audit');
assert(
  ci.jobs['security-audit'].steps.some(
    (step) => step.run === 'pnpm audit --audit-level high',
  ),
);
const postgres = ci.jobs['browser-db'].services.postgres;
assert.equal(postgres.image, 'postgres:17-alpine');
assert.match(
  postgres.options,
  /(?:^|\s)--health-cmd "pg_isready -h 127\.0\.0\.1 -U \$POSTGRES_USER -d \$POSTGRES_DB"(?:\s|$)/,
  'The runner must pass the PostgreSQL health command as one Docker argument.',
);

const image = ci.jobs.image.steps.find((step) =>
  step.uses?.startsWith('docker/build-push-action@'),
);
assert.equal(image.with.push, false);
assert.equal(image.with.outputs, 'type=cacheonly');

for (const job of Object.values(ci.jobs)) {
  assert(job['timeout-minutes'] > 0);
  for (const step of job.steps) {
    if (step.uses) assert.match(step.uses, /^[^@]+@[a-f\d]{40}$/);
    assert.notEqual(step.with?.push, true);
  }
}

const [aggregate] = ci.jobs.ci.steps;
const keys = ['QUALITY', 'BROWSER_DB', 'SECURITY_AUDIT', 'IMAGE'];
const success = Object.fromEntries(
  keys.map((key, index) => {
    assert.equal(
      aggregate.env[key],
      '${{ needs.' + required[index] + '.result }}',
    );
    return [key, 'success'];
  }),
);
function status(env) {
  return spawnSync('bash', ['-e', '-c', aggregate.run], { env }).status;
}
assert.equal(status(success), 0);
for (const key of keys) {
  for (const result of ['failure', 'skipped', 'cancelled']) {
    assert.equal(status({ ...success, [key]: result }), 1);
  }
}
console.log(
  'CI contract passed, including all aggregate success and rejection cases.',
);
