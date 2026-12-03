import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

const workflow = parse(readFileSync('.github/workflows/deploy.yml', 'utf8'));
const { select, publish, deploy } = workflow.jobs;
const selector = select.steps.find((step) => step.id === 'request').run;
const repo = '0-sayed/roznama';
const sha = 'a'.repeat(40);
const digest = 'sha256:' + 'b'.repeat(64);
const run = {
  name: 'Continuous integration',
  status: 'completed',
  conclusion: 'success',
  event: 'push',
  head_branch: 'main',
  head_repository: { full_name: repo, fork: false },
  head_sha: sha,
  run_number: 12,
};
const staging = { repository: { full_name: repo }, workflow_run: run };
const production = { repository: { full_name: repo }, inputs: { sha, digest } };
const scratch = mkdtempSync(join(tmpdir(), 'roznama-workflow-'));
let cases = 0;

function check(event, data, expected = '', ref = 'refs/heads/main') {
  const payload = join(scratch, 'payload.json');
  const output = join(scratch, 'output');
  writeFileSync(payload, JSON.stringify(data));
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', selector], {
    env: {
      PATH: process.env.PATH,
      GITHUB_EVENT_NAME: event,
      GITHUB_EVENT_PATH: payload,
      GITHUB_OUTPUT: output,
      GITHUB_REF: ref,
    },
  });
  assert.equal(result.status, expected ? 0 : 1);
  assert.equal(readFileSync(output, 'utf8'), expected);
  cases++;
}

try {
  check(
    'workflow_run',
    staging,
    `target=staging\nsha=${sha}\nsequence=12\ndigest=\n`,
  );
  check('workflow_run', staging, '', 'refs/heads/feature');
  for (const bad of [
    { status: 'in_progress' },
    { conclusion: 'failure' },
    { conclusion: 'cancelled' },
    { event: 'pull_request' },
    { head_branch: 'feature' },
    { head_repository: { full_name: 'untrusted/roznama', fork: true } },
    { head_repository: { full_name: repo, fork: true } },
    { head_sha: sha.toUpperCase() },
    { head_sha: sha + '\n' },
    { run_number: 0 },
  ]) {
    check('workflow_run', { ...staging, workflow_run: { ...run, ...bad } });
  }
  check(
    'workflow_dispatch',
    production,
    `target=production\nsha=${sha}\nsequence=0\ndigest=${digest}\n`,
  );
  check('workflow_dispatch', production, '', 'refs/heads/feature');
  check('workflow_dispatch', {
    ...production,
    inputs: { sha, digest: 'latest' },
  });
  check('workflow_dispatch', {
    ...production,
    inputs: { sha: 'main', digest },
  });
  check('workflow_dispatch', {
    ...production,
    inputs: { sha, digest: digest + '\n' },
  });
  check('workflow_dispatch', {
    ...production,
    repository: { full_name: 'fork/roznama' },
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

assert.deepEqual(workflow.on.workflow_run, {
  workflows: ['Continuous integration'],
  types: ['completed'],
  branches: ['main'],
});
assert.deepEqual(workflow.permissions, {});
assert.deepEqual(select.permissions, {});
assert.deepEqual(publish.permissions, { contents: 'read', packages: 'write' });
assert.deepEqual(deploy.permissions, {});
assert.deepEqual(deploy.needs, ['select', 'publish']);
assert.equal(deploy.environment, '${{ needs.select.outputs.target }}');
assert.match(deploy.if, /github.ref == 'refs\/heads\/main'/);
assert.match(deploy.if, /&& github\.ref_protected\s*&&/);
assert.equal(deploy.concurrency['cancel-in-progress'], false);
assert.match(deploy.concurrency.group, /format\('roznama-staging-\{0\}'/);
assert.match(deploy.if, /!cancelled\(\).*needs.select.result == 'success'/s);
assert.match(
  deploy.if,
  /target == 'staging' && needs.publish.result == 'success'/,
);
assert.match(
  deploy.if,
  /target == 'production' && needs.publish.result == 'skipped'/,
);
assert.match(publish.if, /target == 'staging'/);
assert.equal(
  publish.steps.find((step) => step.id === 'image').with['build-args'].trim(),
  'ROZNAMA_REVISION=${{ needs.select.outputs.sha }}',
);
assert.doesNotMatch(JSON.stringify({ select, publish }), /DEPLOY_|secrets\./);
for (const step of Object.values(workflow.jobs).flatMap((job) => job.steps)) {
  if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
  if (step.uses?.startsWith('actions/checkout@')) {
    assert.equal(step.with.ref, '${{ needs.select.outputs.sha }}');
    assert.equal(step.with['persist-credentials'], false);
  }
}
const send = deploy.steps.find((step) => step.id === 'send');
const names = [
  'DEPLOY_SSH_PRIVATE_KEY',
  'DEPLOY_HOST',
  'DEPLOY_KNOWN_HOSTS',
  'DEPLOY_USER',
];
for (const name of names) {
  assert.equal(send.env[name], '${{ secrets.' + name + ' }}');
}
for (const option of [
  'BatchMode=yes',
  'IdentitiesOnly=yes',
  'StrictHostKeyChecking=yes',
]) {
  assert.ok(send.run.includes(option));
}
assert.match(send.run, /umask 077/);
assert.match(send.run, /UserKnownHostsFile=/);
assert.match(send.run, /GlobalKnownHostsFile=\/dev\/null/);
assert.match(send.run, /printf '%s %s %s\\n' .* \|/);
console.log(
  `Deploy workflow contract passed (${cases} event cases and job/SSH checks).`,
);
