import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';

const environmentName = 'performance-review';
type Environment = {
  id: number;
  name: string;
  protection_rules: {
    type: string;
    reviewers?: {type: string; reviewer: {id: number}}[];
  }[];
};
type Review = {
  state: string;
  comment: string | null;
  user: {id: number; login: string};
  environments: {id: number; name: string}[];
};
type Request = {
  state: string;
  base: {sha: string; ref: string};
  head: {sha: string};
};
type Job = {name: string; conclusion: string | null};
type Inputs = {
  pr: string;
  run: string;
  attempt: string;
  head: string;
  base: string;
  branch: string;
  comparison: string;
  measuredAttempt: string;
  verdict: string;
  scope: string;
  mode: string;
  static: string;
  workspace: string;
  editor: string;
  plan: string;
  groupCount: string;
  performance: string;
  assessment: string;
  preflight: string;
  review: string;
};

function reviewers(environment: Environment) {
  assert.equal(environment.name, environmentName);
  assert.ok(Number.isSafeInteger(environment.id) && environment.id > 0);
  const rules = environment.protection_rules.filter(
    (rule) => rule.type === 'required_reviewers'
  );
  assert.equal(rules.length, 1, 'Required reviewers must be configured');
  const users = rules[0].reviewers?.filter(
    (entry) =>
      entry.type === 'User' &&
      Number.isSafeInteger(entry.reviewer.id) &&
      entry.reviewer.id > 0
  );
  assert.ok(
    users?.length,
    'Configure individual maintainers for performance-review'
  );
  return users.map((entry) => entry.reviewer.id);
}

function approval(id: string, environment: Environment, history: Review[]) {
  const designated = reviewers(environment);
  const matching = history.filter(
    (entry) => entry.comment?.trim().split(/\s+/)[0] === id
  );
  assert.equal(
    matching.length,
    1,
    'Expected one review for this comparison ID'
  );
  const [record] = matching;
  assert.equal(record.state, 'approved', 'The comparison was not approved');
  assert.ok(
    record.environments.some(
      (item) => item.id === environment.id && item.name === environmentName
    ),
    'Wrong review environment'
  );
  assert.ok(
    designated.includes(record.user.id),
    'Reviewer is not a designated maintainer'
  );
  assert.match(record.user.login, /^[a-zA-Z0-9-]+$/);
  const rationale = record.comment!.trim().slice(id.length).trim();
  assert.ok(
    /\p{L}/u.test(rationale.replace(/https?:\/\/\S+/gi, '')),
    'Approval requires a rationale'
  );
  return (
    'Approved by ' +
    record.user.login +
    ' for `' +
    id +
    '`\n\n    ' +
    rationale.replace(/\s+/g, ' ')
  );
}

function api(path: string) {
  return JSON.parse(
    execFileSync('gh', ['api', 'repos/{owner}/{repo}/' + path], {
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024,
    })
  );
}

// Only the trusted checkout executes this file. No dependency installation is needed.
export function decide(
  input: Inputs,
  phase: 'preflight' | 'final',
  read: (path: string) => unknown = api
) {
  for (const value of [input.run, input.pr, input.attempt])
    assert.match(value, /^[1-9]\d*$/);
  for (const sha of [input.base, input.head])
    assert.match(sha, /^[a-f0-9]{40}$/);
  const reduced = input.mode === 'docs' || input.mode === 'openspec';
  assert.ok(reduced || input.mode === 'full', 'Missing or invalid check scope');
  const required = {
    'Change scope': input.scope,
    'Build, types, lint and formatting': input.static,
  };
  const workloads = {
    'Analyzer, CLI and package tests': input.workspace,
    'VS Code extension and CLI parity': input.editor,
    'Performance plan': input.plan,
    Benchmarks: input.performance,
    'Performance assessment': input.assessment,
  };
  const prerequisites = reduced ? required : {...required, ...workloads};
  for (const [name, result] of Object.entries(prerequisites))
    assert.equal(result, 'success', name + ' did not pass');
  if (reduced) {
    assert.equal(phase, 'final');
    for (const [name, result] of Object.entries({
      ...workloads,
      preflight: input.preflight,
      review: input.review,
    }))
      assert.equal(result, 'skipped', name + ' should have been skipped');
    for (const value of [
      input.verdict,
      input.comparison,
      input.measuredAttempt,
      input.groupCount,
    ])
      assert.equal(value, '', 'Unexpected performance evidence');
  } else {
    assert.equal(
      input.measuredAttempt,
      input.attempt,
      'Run all jobs again for a new comparison'
    );
    assert.match(input.groupCount, /^[1-6]$/, 'Missing verified group count');
    assert.match(input.comparison, /^[a-f0-9]{64}$/);
  }
  const run = 'actions/runs/' + input.run;
  if (input.attempt !== '1') {
    // A partial rerun can inherit successful needs from a different attempt.
    const {jobs} = read(
      run + '/attempts/' + input.attempt + '/jobs?per_page=100'
    ) as {jobs: Job[]};
    // The matrix has one aggregate needs result but individual job names.
    const expected = Object.keys(prerequisites).flatMap((name) =>
      name === 'Benchmarks'
        ? Array.from(
            {length: Number(input.groupCount)},
            (_, index) => name + ' (' + (index + 1) + ')'
          )
        : [name]
    );
    for (const name of expected) {
      // The reusable workflow's caller prefixes the API check names.
      const current = jobs.filter((job) => job.name === 'PR / ' + name);
      assert.ok(
        current.length === 1 && current[0].conclusion === 'success',
        'Rerun all jobs including ' + name
      );
    }
  }
  const pr = read('pulls/' + input.pr) as Request;
  assert.equal(pr.state, 'open');
  assert.equal(pr.head.sha, input.head, 'Pull request head changed');
  assert.equal(pr.base.sha, input.base, 'Pull request base changed');
  assert.equal(pr.base.ref, input.branch, 'Pull request target changed');
  if (reduced)
    return (
      'Static checks passed for `' +
      input.mode +
      '`. Functional and performance checks were intentionally skipped.'
    );
  if (input.verdict === 'passed') {
    assert.equal(input.preflight, 'skipped', 'Unexpected review preflight');
    assert.equal(phase, 'final');
    assert.equal(
      input.review,
      'skipped',
      'Unexpected review on clean evidence'
    );
    return (
      'Verified comparison `' + input.comparison + '` passed without review.'
    );
  }
  assert.equal(
    input.verdict,
    'regression',
    'Only confirmed regressions can be reviewed'
  );
  const environment = read('environments/' + environmentName) as Environment;
  if (phase === 'preflight') {
    reviewers(environment);
    return (
      'Review the affected metrics. Begin the approval comment with `' +
      input.comparison +
      '` followed by a rationale and optional follow-up URL.'
    );
  }
  assert.equal(input.preflight, 'success', 'Review preflight did not pass');
  assert.equal(input.review, 'success', 'Review did not complete successfully');
  return approval(
    input.comparison,
    environment,
    read(run + '/approvals') as Review[]
  );
}

if (import.meta.main) {
  const env = process.env;
  const phase = process.argv[2];
  assert.ok(phase === 'preflight' || phase === 'final');
  try {
    const message = decide(
      {
        pr: env.PR_NUMBER!,
        run: env.GITHUB_RUN_ID!,
        attempt: env.GITHUB_RUN_ATTEMPT!,
        head: env.HEAD_SHA!,
        base: env.BASE_SHA!,
        branch: env.GITHUB_BASE_REF!,
        comparison: env.COMPARISON!,
        measuredAttempt: env.MEASURED_ATTEMPT!,
        verdict: env.VERDICT!,
        scope: env.SCOPE_RESULT!,
        mode: env.SCOPE_MODE!,
        static: env.STATIC_RESULT!,
        workspace: env.WORKSPACE_RESULT!,
        editor: env.EDITOR_RESULT!,
        plan: env.PLAN!,
        groupCount: env.GROUP_COUNT!,
        performance: env.PERFORMANCE!,
        assessment: env.ASSESSMENT!,
        preflight: env.PREFLIGHT!,
        review: env.REVIEW!,
      },
      phase
    );
    appendFileSync(env.GITHUB_STEP_SUMMARY!, message + '\n');
  } catch (error) {
    appendFileSync(
      env.GITHUB_STEP_SUMMARY!,
      'Performance decision unavailable. Inspect the failed prerequisite or review evidence and rerun all jobs.\n'
    );
    throw error;
  }
}
