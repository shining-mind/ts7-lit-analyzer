import {expect, test} from 'vitest';
import {lastSuccess} from './history.js';

const success = {
  id: 1,
  run_attempt: 1,
  head_sha: 'current',
  conclusion: 'success',
  event: 'schedule',
  display_title: 'Full performance',
  updated_at: '2026-01-01',
};
const latest = {...success, id: 2, updated_at: '2026-01-02'};
const jobs = () => [{name: 'Full performance', conclusion: 'success'}];

test('the first run, changed SHA and unavailable full jobs require measurement', () => {
  expect(lastSuccess('current', [], jobs)).toBeUndefined();
  expect(lastSuccess('changed', [success], jobs)).toBeUndefined();
  expect(lastSuccess('current', [success], () => [])).toBeUndefined();
  expect(lastSuccess('current', [success], jobs)).toEqual(success);
});

test.each(['failure', 'cancelled', 'timed_out', null])(
  'a later %s overrides previous success',
  (conclusion) => {
    expect(
      lastSuccess('current', [success, {...latest, conclusion}], jobs)
    ).toBeUndefined();
  }
);

test('idle nights, calibration and PRs cannot qualify as full attempts', () => {
  const skipped = (run: {id: number}) => [
    {
      name: 'Full performance',
      conclusion: run.id === 1 ? 'success' : 'skipped',
    },
  ];
  const calibration = {
    ...latest,
    event: 'workflow_dispatch',
    display_title: 'Performance calibration',
  };
  const pr = {...latest, event: 'pull_request'};
  expect(lastSuccess('current', [latest], skipped)).toBeUndefined();
  expect(lastSuccess('current', [latest, success], skipped)).toEqual(success);
  expect(lastSuccess('current', [calibration, pr], jobs)).toBeUndefined();
  expect(
    lastSuccess('current', [{...latest, event: 'workflow_dispatch'}], jobs)
  ).toMatchObject({id: 2});
});
