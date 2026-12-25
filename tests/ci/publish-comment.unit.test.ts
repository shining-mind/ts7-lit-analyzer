import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {expect, test} from 'vitest';
import {currentPull, updateFor} from './publish-comment.js';

const pr = {
  number: 7,
  state: 'open',
  head: {ref: 'feature', sha: 'a'.repeat(40), repo: {id: 42}},
  base: {ref: 'main', sha: 'b'.repeat(40)},
};
const run = {
  id: 37,
  run_attempt: 2,
  event: 'pull_request',
  conclusion: 'success',
  path: '.github/workflows/pull-request.yml',
  head_sha: pr.head.sha,
  head_branch: pr.head.ref,
  head_repository: {id: 42, full_name: 'example/project'},
  pull_requests: [pr],
};

test('a fork without event associations needs one exact open PR from GitHub', () => {
  const fork = {...run, pull_requests: []};
  expect(currentPull(fork, [pr])).toBe(pr);
  expect(currentPull(fork, [pr, {...pr, number: 8}])).toBeUndefined();
  for (const head of [
    {...pr.head, ref: 'other'},
    {...pr.head, sha: 'c'.repeat(40)},
    {...pr.head, repo: {id: 8}},
    {...pr.head, repo: null},
  ])
    expect(currentPull(fork, [{...pr, head}])).toBeUndefined();
});
test('only current checks qualify, including measurements alongside failed functional jobs', () => {
  expect(currentPull({...run, conclusion: 'failure'}, [pr])).toBe(pr);
  for (const changed of [
    {event: 'push'},
    {path: 'other.yml'},
    {conclusion: 'skipped'},
    {conclusion: 'cancelled'},
  ])
    expect(currentPull({...run, ...changed}, [pr])).toBeUndefined();
  for (const changed of [
    {number: 1},
    {state: 'closed'},
    {base: {...pr.base, ref: 'other'}},
    {base: {...pr.base, sha: 'd'.repeat(40)}},
  ])
    expect(currentPull(run, [{...pr, ...changed}])).toBeUndefined();
});
test('only the bot-owned marked comment is updated and older attempts cannot replace it', () => {
  const created = updateFor(run, [], 'report')!;
  expect(created.id).toBeUndefined();
  const owned = {
    id: 21,
    user: {login: 'github-actions[bot]'},
    body: created.body,
  };
  const others = [
    {...owned, id: 1, user: {login: 'contributor'}},
    {...owned, id: 2, body: 'different report'},
  ];
  expect(updateFor(run, others, 'report')).toEqual(created);
  expect(updateFor(run, [owned], 'report')).toBeUndefined();
  expect(updateFor({...run, id: 36}, [owned], 'old')).toBeUndefined();
  expect(updateFor({...run, run_attempt: 1}, [owned], 'old')).toBeUndefined();
  expect(
    updateFor({...run, run_attempt: 3}, [...others, owned], 'new')?.id
  ).toBe(21);
  expect(updateFor({...run, id: 38, run_attempt: 1}, [owned], 'new')?.id).toBe(
    21
  );
  expect(() => updateFor(run, [owned, owned], 'ambiguous')).toThrow();
});
test('only the isolated default-branch publisher can write, without PR artifacts or caches', () => {
  const workflow = (name: string) =>
    parse(
      readFileSync(
        new URL('../../.github/workflows/' + name + '.yml', import.meta.url),
        'utf8'
      )
    );
  const config = workflow('performance-comment');
  expect(config.on).toEqual({
    workflow_run: {
      workflows: [workflow('pull-request').name],
      types: ['completed'],
    },
  });
  expect(config.permissions).toEqual({});
  const {prepare, publish} = config.jobs;
  expect(prepare.permissions['pull-requests']).toBe('read');
  expect(publish.permissions).toEqual({
    contents: 'read',
    actions: 'read',
    'pull-requests': 'write',
  });
  expect(publish.needs).toBe('prepare');
  for (const job of [prepare, publish]) {
    expect(job.steps[0].with).toEqual({
      ref: '${{ github.sha }}',
      'persist-credentials': false,
    });
    for (const step of job.steps) expect(step.run ?? '').not.toContain('${{');
  }
  expect(
    publish.steps.map((step: {uses?: string}) => step.uses?.split('@')[0])
  ).toEqual(['actions/checkout', 'actions/setup-node', undefined]);
  expect(
    prepare.steps.find((step: {uses?: string}) =>
      step.uses?.startsWith('actions/download-artifact')
    ).with['run-id']
  ).toBe('${{ github.event.workflow_run.id }}');
});
