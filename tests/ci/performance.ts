import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  appendFileSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import {join} from 'node:path';
import {readReport} from '../performance/reporting/replay.js';
import {changedFiles, endpoint} from '../performance/runner/inputs.js';
import {pairs, verifyReport} from './assessment.js';
import type {Attempt} from '../performance/runner/execute.js';
import type {Selection, Verdict} from '../performance/types.js';
import {
  maxGroups,
  measurementGroups,
  pullRequestSelection,
} from './selection.js';

function required(name: string, pattern: RegExp) {
  const value = process.env[name];
  assert.ok(value && pattern.test(value), 'Invalid ' + name);
  return value;
}

function readBounded(path: string, limit: number) {
  const stat = lstatSync(path);
  assert.ok(
    stat.isFile() && stat.size > 0 && stat.size <= limit,
    'Missing or oversized evidence'
  );
  return readFileSync(path, 'utf8');
}

type Run = {
  pr: string;
  run: string;
  attempt: string;
  base: string;
  head: string;
  changedLockfiles: string[];
};

export function comparisonPlan(
  run: Run,
  group: number,
  selection: Selection[],
  singleSeries = true
) {
  const selected = selection
    .filter((item) => item.selected)
    .map((item) => item.name);
  for (const name of selected) assert.match(name, /^[a-z][a-z0-9-]*$/);
  assert.ok(selected.length, 'Empty measurement group');
  return {
    ...run,
    group,
    selection,
    command: [
      'pnpm',
      'perf:compare',
      '--base',
      run.base,
      '--head',
      run.head,
      '--pairs',
      String(pairs),
      ...(singleSeries ? ['--single-series'] : []),
      '--format',
      'json',
      ...selected,
    ],
  };
}

type Plan = ReturnType<typeof comparisonPlan>;

function artifact(plan: Plan) {
  return `performance-${plan.run}-${plan.attempt}-${plan.group}`;
}

export type Comparison = {
  name: string;
  product: Selection['product'];
  status: Verdict;
  attempts: Attempt[];
};

export function assessGroups(dir: string, plans: Plan[]) {
  assert.ok(
    plans.length > 0 && plans.length <= maxGroups,
    'Invalid group count'
  );
  assert.deepEqual(
    readdirSync(dir).sort(),
    plans.map(artifact).sort(),
    'Unexpected measurement groups'
  );
  const hash = createHash('sha256');
  const comparisons: Comparison[] = [];
  const decisions = new Map<string, Verdict>();
  let identity;
  for (const plan of plans) {
    const folder = join(dir, artifact(plan));
    assert.ok(lstatSync(folder).isDirectory(), 'Expected group directory');
    assert.deepEqual(
      JSON.parse(readBounded(join(folder, 'plan.json'), 1024 * 1024)),
      plan,
      'Stale or incompatible comparison plan'
    );
    const data = readBounded(join(folder, 'report.json'), 32 * 1024 * 1024);
    const report = readReport(data);
    assert.deepEqual(report.command, plan.command, 'Wrong comparison command');
    const group = verifyReport(
      report,
      plan.selection,
      plan.base,
      plan.head,
      plan.command.includes('--single-series')
    );
    const {node, typescript, platform, arch, repeats, largeEditRepeats} =
      report.environment!;
    for (const value of [node, typescript, platform, arch]) {
      assert.ok(
        typeof value === 'string' && value.length,
        'Missing runner information'
      );
    }
    const current = {
      workload: report.inputs?.workload,
      node,
      typescript,
      platform,
      arch,
      repeats,
      largeEditRepeats,
    };
    identity ??= current;
    assert.deepEqual(current, identity, 'Incompatible measurement groups');
    for (const [name, decision] of group) {
      assert.ok(!decisions.has(name), 'Duplicate scenario across groups');
      decisions.set(name, decision);
      const scenario = plan.selection.find((item) => item.name === name);
      assert.ok(scenario);
      comparisons.push({
        name,
        product: scenario.product,
        status: decision,
        attempts: report.results[name].attempts,
      });
    }
    hash
      .update(JSON.stringify(plan))
      .update(createHash('sha256').update(data).digest());
  }
  return {comparisons, decisions, digest: hash.digest('hex')};
}

export function comparisonPlans(
  run: Omit<Run, 'changedLockfiles'>,
  singleSeries: boolean
) {
  const changed = changedFiles(endpoint(run.base), endpoint(run.head));
  const changedLockfiles = [
    'pnpm-lock.yaml',
    'tests/fixtures/reference/pnpm-lock.yaml',
  ].filter((file) => changed.includes(file));
  return measurementGroups(pullRequestSelection(changed)).map((group, i) =>
    comparisonPlan({...run, changedLockfiles}, i + 1, group, singleSeries)
  );
}

function main() {
  const [mode, dir] = process.argv.slice(2);
  const sha = /^[0-9a-f]{40}$/;
  const number = /^[1-9][0-9]*$/;
  const base = required('BASE_SHA', sha);
  const head = required('HEAD_SHA', sha);
  assert.ok(mode === 'matrix' || mode === 'plan' || mode === 'assess');
  assert.equal(endpoint('HEAD').revision, mode === 'assess' ? base : head);
  const run = {
    pr: required('PR_NUMBER', number),
    run: required('GITHUB_RUN_ID', number),
    attempt: required('GITHUB_RUN_ATTEMPT', number),
    base,
    head,
  };
  const plans = comparisonPlans(
    run,
    process.env.PERFORMANCE_REVIEW !== 'required'
  );
  const summary = required('GITHUB_STEP_SUMMARY', /.+/);
  if (mode === 'matrix') {
    const groups = plans.map((plan) => plan.group);
    appendFileSync(
      required('GITHUB_OUTPUT', /.+/),
      'groups=' + JSON.stringify(groups) + '\n'
    );
    for (const plan of plans) {
      const names = plan.selection
        .filter((item) => item.selected)
        .map((item) => item.name);
      appendFileSync(
        summary,
        'Group ' + plan.group + ' — ' + names.join(', ') + '\n\n'
      );
    }
    return;
  }
  if (mode === 'plan') {
    const group = Number(required('PERF_GROUP', number));
    const plan = plans[group - 1];
    assert.ok(plan, 'Unexpected measurement group');
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
    writeFileSync(
      join(dir, 'arguments'),
      plan.command.slice(2).join('\n') + '\n'
    );
    appendFileSync(
      summary,
      [
        '### Pull request comparison — group ' + group + ' of ' + plans.length,
        'Changed lockfiles — ' + (plan.changedLockfiles.join(', ') || 'none'),
        'Reproduce after checking out the head commit and preparing Native Preview',
        '    ' + plan.command.join(' '),
        'See plan.json for the reason behind each selection and omission.',
        '',
      ].join('\n\n')
    );
    return;
  }

  const {decisions, digest} = assessGroups(dir, plans);
  const rows = [...decisions].map(
    ([name, value]) => '| ' + name + ' | ' + value + ' |'
  );
  const verdict = [...decisions.values()].includes('inconclusive')
    ? 'inconclusive'
    : [...decisions.values()].includes('regression')
      ? 'regression'
      : 'passed';
  appendFileSync(
    summary,
    [
      '### Performance assessment — ' + verdict,
      '',
      'Comparison ID `' + digest + '`',
      '',
      '| Scenario | Decision |',
      '| --- | --- |',
      ...rows,
      '',
    ].join('\n')
  );
  appendFileSync(
    required('GITHUB_OUTPUT', /.+/),
    [
      'verdict=' + verdict,
      'comparison=' + digest,
      'attempt=' + run.attempt,
      'count=' + plans.length,
      '',
    ].join('\n')
  );
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    // Assertion diffs may contain arbitrary text from a fork's artifact.
    const message =
      error instanceof Error ? error.message.split('\n')[0] : 'Invalid input';
    console.error('Performance evidence rejected: ' + message.slice(0, 200));
    process.exitCode = 1;
  }
}
