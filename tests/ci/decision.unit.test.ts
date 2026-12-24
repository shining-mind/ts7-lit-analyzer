import {expect, test} from 'vitest';
import {decide} from './decision.js';

const input = {
  pr: '7',
  run: '30',
  attempt: '1',
  measuredAttempt: '1',
  branch: 'main',
  head: 'a'.repeat(40),
  base: 'b'.repeat(40),
  comparison: 'c'.repeat(64),
  verdict: 'regression',
  scope: 'success',
  mode: 'full',
  static: 'success',
  workspace: 'success',
  editor: 'success',
  assessment: 'success',
  plan: 'success',
  groupCount: '4',
  performance: 'success',
  preflight: 'success',
  review: 'success',
};
const clean = {
  ...input,
  verdict: 'passed',
  preflight: 'skipped',
  review: 'skipped',
};
const target = {id: 42, name: 'performance-review'};
const record = {
  environments: [target],
  state: 'approved',
  user: {login: 'owner', id: 21},
  comment: input.comparison + ' Accepted for correctness https://example.org/1',
};
const request = {
  state: 'open',
  head: {sha: input.head},
  base: {ref: input.branch, sha: input.base},
};
const jobs = [
  'Change scope',
  'Static',
  'Workspace',
  'Editor',
  'Performance plan',
  'Performance measurements (1)',
  'Performance measurements (2)',
  'Performance measurements (3)',
  'Performance measurements (4)',
  'Performance assessment',
].map((name) => ({name, conclusion: 'success'}));
function read(overrides: Record<string, unknown> = {}) {
  const sources: Record<string, unknown> = {
    'pulls/7': request,
    'actions/runs/30/attempts/2/jobs?per_page=100': {jobs},
    'environments/performance-review': {
      ...target,
      protection_rules: [
        {
          type: 'required_reviewers',
          reviewers: [{type: 'User', reviewer: {id: 21}}],
        },
      ],
    },
    'actions/runs/30/approvals': [record],
    ...overrides,
  };
  return (path: string) => {
    if (!sources[path]) throw new Error('Unavailable ' + path);
    return sources[path];
  };
}

test.each(['docs', 'openspec'])(
  'only authorized %s skips pass with a fresh static result',
  (mode) => {
    const reduced = {
      ...clean,
      mode,
      verdict: '',
      comparison: '',
      measuredAttempt: '',
      workspace: 'skipped',
      editor: 'skipped',
      plan: 'skipped',
      groupCount: '',
      performance: 'skipped',
      assessment: 'skipped',
    };
    const onlyRequest = read({'environments/performance-review': null});
    expect(decide(reduced, 'final', onlyRequest)).toContain(
      'intentionally skipped'
    );
    expect(() => decide(reduced, 'preflight', onlyRequest)).toThrow();
    for (const change of [
      {mode: ''},
      {mode: 'unknown'},
      {mode: 'full'},
      {scope: 'skipped'},
      {static: 'failure'},
      {workspace: 'cancelled'},
      {editor: 'failure'},
      {plan: 'success'},
      {groupCount: '1'},
      {performance: 'success'},
      {assessment: 'success'},
      {preflight: 'success'},
      {review: 'success'},
      {verdict: 'passed'},
      {comparison: input.comparison},
      {measuredAttempt: '1'},
      {head: input.base},
      {base: input.head},
    ]) {
      expect(() =>
        decide({...reduced, ...change}, 'final', onlyRequest)
      ).toThrow();
    }
    const rerun = {...reduced, attempt: '2'};
    const rerunJobs = (count: number) =>
      read({
        'actions/runs/30/attempts/2/jobs?per_page=100': {
          jobs: jobs.slice(0, count),
        },
      });
    expect(decide(rerun, 'final', rerunJobs(2))).toContain(
      'intentionally skipped'
    );
    expect(() => decide(rerun, 'final', rerunJobs(1))).toThrow('Static');
  }
);

test('clean evidence passes without environment access and only with a skipped review', () => {
  expect(
    decide(clean, 'final', read({'environments/performance-review': null}))
  ).toContain('without review');
  expect(() =>
    decide({...clean, review: 'success'}, 'final', read())
  ).toThrow();
});
test('preflight requires protection before review and the final record carries the reason and link', () => {
  expect(
    decide(input, 'preflight', read({'actions/runs/30/approvals': null}))
  ).toContain(input.comparison);
  const summary = decide(input, 'final', read());
  expect(summary).toContain('owner');
  expect(summary).toContain(record.comment.slice(65));
  for (const phase of ['preflight', 'final'] as const) {
    expect(() =>
      decide(
        input,
        phase,
        read({
          'environments/performance-review': {...target, protection_rules: []},
        })
      )
    ).toThrow();
  }
});
test('a trade-off cannot waive failed prerequisites, uncertainty or stale evidence', () => {
  for (const field of [
    'scope',
    'static',
    'workspace',
    'editor',
    'plan',
    'performance',
    'assessment',
    'preflight',
    'review',
  ]) {
    for (const result of ['failure', 'cancelled', 'skipped', '']) {
      expect(() =>
        decide({...input, [field]: result}, 'final', read())
      ).toThrow();
    }
  }
  expect(() => decide({...clean, editor: 'failure'}, 'final', read())).toThrow(
    'Editor did not pass'
  );
  expect(() =>
    decide({...input, workspace: 'skipped'}, 'preflight', read())
  ).toThrow('Workspace did not pass');
  for (const verdict of ['', 'inconclusive', 'failed']) {
    expect(() => decide({...input, verdict}, 'final', read())).toThrow();
  }
  for (const change of [
    {state: 'closed'},
    {head: {sha: input.base}},
    {base: {...request.base, sha: input.head}},
    {base: {...request.base, ref: 'other'}},
  ]) {
    expect(() =>
      decide(input, 'final', read({'pulls/7': {...request, ...change}}))
    ).toThrow();
  }
});
test('approval must be unique, attributable and specific to the current comparison', () => {
  for (const history of [
    null,
    [],
    [record, record],
    [{...record, comment: null}],
    [{...record, comment: input.comparison + '  '}],
    [{...record, comment: input.comparison + ' https://example.org/2'}],
    [{...record, comment: 'd'.repeat(64) + ' Old reason'}],
    [{...record, state: 'rejected'}],
    [{...record, environments: [{...target, id: 1}]}],
    [{...record, user: {login: 'unknown', id: 10}}],
  ]) {
    expect(() =>
      decide(input, 'final', read({'actions/runs/30/approvals': history}))
    ).toThrow();
  }
});
test('a full rerun needs fresh measurements and all required jobs in that attempt', () => {
  const rerun = {...clean, attempt: '2', measuredAttempt: '2'};
  expect(decide(rerun, 'final', read())).toContain('passed');
  for (const groupCount of ['', '0', '5']) {
    expect(() => decide({...rerun, groupCount}, 'final', read())).toThrow(
      'group count'
    );
  }
  expect(
    decide(
      {...rerun, groupCount: '2'},
      'final',
      read({
        'actions/runs/30/attempts/2/jobs?per_page=100': {
          jobs: jobs.filter(({name}) => !/\([34]\)$/.test(name)),
        },
      })
    )
  ).toContain('passed');
  expect(() =>
    decide(
      rerun,
      'final',
      read({
        'actions/runs/30/attempts/2/jobs?per_page=100': {
          jobs: jobs.filter(
            ({name}) => name !== 'Performance measurements (3)'
          ),
        },
      })
    )
  ).toThrow('Performance measurements (3)');
  expect(() =>
    decide({...rerun, measuredAttempt: '1'}, 'final', read())
  ).toThrow();
  expect(() =>
    decide(
      rerun,
      'final',
      read({
        'actions/runs/30/attempts/2/jobs?per_page=100': {jobs: jobs.slice(1)},
      })
    )
  ).toThrow();
});
