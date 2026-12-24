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
  static: 'success',
  workspace: 'success',
  editor: 'success',
  assessment: 'success',
  performance: 'success',
  review: 'success',
};
const clean = {...input, verdict: 'passed', review: 'skipped'};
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
const jobs = ['Static', 'Workspace', 'Editor', 'Performance measurements'].map(
  (name) => ({name, conclusion: 'success'})
);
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
    'static',
    'workspace',
    'editor',
    'performance',
    'assessment',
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
