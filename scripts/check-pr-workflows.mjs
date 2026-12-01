import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function loadWorkflow(name, job) {
  const workflow = parse(
    readFileSync(
      new URL(`../.github/workflows/${name}.yml`, import.meta.url),
      'utf8',
    ),
  );
  assert(workflow.on.pull_request_target);
  const [step] = workflow.jobs[job].steps;
  assert.equal(workflow.jobs[job].steps.length, 1);
  assert.match(step.uses, /^actions\/github-script@/);
  return new AsyncFunction(
    'context',
    'github',
    'core',
    'setTimeout',
    step.with.script,
  );
}

async function run(
  script,
  {
    title = 'chore: bootstrap project',
    responses = [true],
    author = 'User',
    assignees = [],
  } = {},
) {
  const failures = [];
  const assignments = [];
  const context = {
    repo: { owner: 'fixture', repo: 'fixture' },
    payload: {
      pull_request: {
        number: 1,
        title,
        user: { type: author, login: 'author' },
        assignees,
      },
    },
  };
  const github = {
    rest: {
      pulls: { get: async () => ({ data: { mergeable: responses.shift() } }) },
      issues: {
        addAssignees: async (input) => assignments.push(input.assignees),
      },
    },
  };
  await script(
    context,
    github,
    { setFailed: (message) => failures.push(message) },
    (fn) => fn(),
  );
  return { failures, assignments };
}

const check = loadWorkflow('pr-check', 'metadata');
assert.deepEqual((await run(check)).failures, []);
assert.equal(
  (await run(check, { title: 'bootstrap project' })).failures.length,
  1,
);
assert.equal((await run(check, { responses: [false] })).failures.length, 1);
assert.deepEqual((await run(check, { responses: [null, true] })).failures, []);
const assign = loadWorkflow('auto-assign-pr', 'assign');
assert.deepEqual((await run(assign)).assignments, [['author']]);
assert.deepEqual((await run(assign, { author: 'Bot' })).assignments, []);
assert.deepEqual(
  (await run(assign, { assignees: [{ login: 'author' }] })).assignments,
  [],
);
console.log('PR metadata workflow checks passed.');
