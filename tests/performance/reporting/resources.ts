import assert from 'node:assert/strict';
import {medianAndMad, median} from '../statistics.js';
import type {Decision, Series, Scenario, Verdict} from '../types.js';

type Stats = ReturnType<typeof medianAndMad>;
export type ResourceAssessment = Record<
  string,
  Decision & {
    unit: 'bytes';
    pairs: number;
    minimumBytes: number;
    base: Stats;
    head: Stats;
    deltaBytes: number;
    deltaPercent: number;
  }
>;

export function resourceValues(
  scenario: Scenario,
  series: Series,
  runs: number
) {
  assert.ok(scenario.resources);
  assert.ok(
    Array.isArray(series.resources) && series.resources.length === runs,
    'Missing resource trials'
  );
  const trials = series.resources.map((data) =>
    scenario.resources!.metrics(data)
  );
  const names = Object.keys(trials[0]);
  assert.ok(names.length, 'Empty resource sample');
  for (const trial of trials) {
    assert.deepEqual(Object.keys(trial), names, 'Different resource scopes');
    for (const value of Object.values(trial))
      assert.ok(
        Number.isSafeInteger(value) && value > 0,
        'Invalid resource sample'
      );
  }
  return Object.fromEntries(
    names.map((name) => [name, trials.map((trial) => trial[name])])
  );
}

export function memorySignal(
  deltaBytes: number,
  deltaPercent: number,
  minimumBytes: number
) {
  return Math.abs(deltaBytes) >= minimumBytes && Math.abs(deltaPercent) >= 15;
}

// Provisional floors for same-revision calibration on the hosted runner.
export function assessResources(
  scenario: Scenario,
  before: Series,
  after: Series,
  pairs: number
): ResourceAssessment {
  const a = resourceValues(scenario, before, pairs);
  const b = resourceValues(scenario, after, pairs);
  assert.deepEqual(Object.keys(a), Object.keys(b), 'Different resource scopes');
  const result: ResourceAssessment = {};
  for (const [name, values] of Object.entries(a)) {
    const base = medianAndMad(values);
    const head = medianAndMad(b[name]);
    const changes = values.map((n, i) => b[name][i] - n);
    const deltaBytes = median(changes);
    const deltaPercent = median(changes.map((n, i) => (100 * n) / values[i]));
    const minimumBytes = (name.endsWith('.heap') ? 4 : 16) * 1024 * 1024;
    const signal = memorySignal(deltaBytes, deltaPercent, minimumBytes);
    const agreement =
      changes.filter((n) => Math.sign(n) === Math.sign(deltaBytes)).length /
      pairs;
    const noisy = [base, head].some(
      (group) => group.mad > Math.max(minimumBytes, group.median * 0.15)
    );
    let status: Verdict = 'stable';
    let reason = 'Within absolute or relative tolerance';
    if (pairs < 4 || noisy || (signal && agreement < 0.75)) {
      status = 'inconclusive';
      reason = 'Short, dispersed or conflicting resource pairs';
    } else if (signal) {
      status = deltaBytes > 0 ? 'regression' : 'improved';
      reason = 'Paired memory change crossed both thresholds';
    }
    result[name] = {
      unit: 'bytes',
      pairs,
      minimumBytes,
      base,
      head,
      deltaBytes,
      deltaPercent,
      status,
      reason,
    };
  }
  return result;
}
