import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync, lstatSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readReport} from '../performance/reporting/replay.js';
import {changedFiles, endpoint} from '../performance/runner/inputs.js';
import {pairs, verifyReport} from './assessment.js';
import {pullRequestSelection} from './selection.js';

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

function main() {
  const [mode, dir] = process.argv.slice(2);
  const sha = /^[0-9a-f]{40}$/;
  const number = /^[1-9][0-9]*$/;
  const base = required('BASE_SHA', sha);
  const head = required('HEAD_SHA', sha);
  assert.ok(mode === 'plan' || mode === 'assess');
  assert.equal(endpoint('HEAD').revision, mode === 'plan' ? head : base);
  const changed = changedFiles(endpoint(base), endpoint(head));
  const selection = pullRequestSelection(changed);
  const selected = selection
    .filter((item) => item.selected)
    .map((item) => item.name);
  for (const name of selected) assert.match(name, /^[a-z][a-z0-9-]*$/);
  const plan = {
    pr: required('PR_NUMBER', number),
    run: required('GITHUB_RUN_ID', number),
    attempt: required('GITHUB_RUN_ATTEMPT', number),
    base,
    head,
    changedLockfiles: [
      'pnpm-lock.yaml',
      'tests/fixtures/reference/pnpm-lock.yaml',
    ].filter((file) => changed.includes(file)),
    selection,
    command: [
      'pnpm',
      'perf:compare',
      '--base',
      base,
      '--head',
      head,
      '--pairs',
      String(pairs),
      '--format',
      'json',
      ...selected,
    ],
  };
  const manifest = join(dir, 'plan.json');
  const summary = required('GITHUB_STEP_SUMMARY', /.+/);
  if (mode === 'plan') {
    writeFileSync(manifest, JSON.stringify(plan, null, 2));
    writeFileSync(
      join(dir, 'arguments'),
      plan.command.slice(2).join('\n') + '\n'
    );
    appendFileSync(
      summary,
      [
        '### Pull request comparison',
        'Changed lockfiles — ' + (plan.changedLockfiles.join(', ') || 'none'),
        'Reproduce after checking out the head commit and preparing Native Preview',
        '    ' + plan.command.join(' '),
        'See plan.json for the reason behind each selection and omission.',
        '',
      ].join('\n\n')
    );
    return;
  }

  assert.deepEqual(
    JSON.parse(readBounded(manifest, 1024 * 1024)),
    plan,
    'Stale or incompatible comparison plan'
  );
  const data = readBounded(join(dir, 'report.json'), 32 * 1024 * 1024);
  const report = readReport(data);
  assert.deepEqual(report.command, plan.command, 'Wrong comparison command');
  const decisions = verifyReport(report, selection, base, head);
  const digest = createHash('sha256')
    .update(JSON.stringify(plan))
    .update(data)
    .digest('hex');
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
  if (verdict === 'inconclusive') {
    process.exitCode = 1;
    console.error(
      'Incomplete or uncertain evidence. Inspect the report before rerunning.'
    );
    return;
  }
  appendFileSync(
    required('GITHUB_OUTPUT', /.+/),
    [
      'verdict=' + verdict,
      'comparison=' + digest,
      'attempt=' + plan.attempt,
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
