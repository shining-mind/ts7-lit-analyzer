import assert from 'node:assert/strict';
import {compareWork} from '../performance/reporting/work.js';
import {registry} from '../performance/registry.js';
import {
  assess,
  needsRepeat,
  type Assessment,
} from '../performance/reporting/classification.js';
import {compareSizes} from '../performance/reporting/growth.js';
import type {Report} from '../performance/reporting/report.js';
import {verdict, type Result} from '../performance/runner/execute.js';
import {assessResources} from '../performance/reporting/resources.js';
import {summarize} from '../performance/statistics.js';
import type {
  Scenario,
  Series,
  Selection,
  Verdict,
} from '../performance/types.js';

export const pairs = 6;

function verifySeries(scenario: Scenario, series: Series) {
  if (scenario.observe) {
    assert.ok(
      Object.keys(series.observations).length,
      'Missing work observations'
    );
  }
  assert.equal(series.samples.length, scenario.sample ? pairs : 0);
  if (!scenario.sample) return;
  for (const sample of series.samples) {
    for (const [name, values] of Object.entries(sample)) {
      assert.ok(
        !Object.hasOwn(Object.prototype, name) && Array.isArray(values),
        'Invalid operation'
      );
    }
  }

  const summary = scenario.verify
    ? scenario.verify(series.samples, series.observations)
    : summarize(series.samples);
  assert.deepEqual(series.summary, summary, 'Invalid sample summary');
  assert.deepEqual(
    series.growth,
    scenario.sizes ? compareSizes(summary, scenario.sizes) : undefined
  );
}

/** Replay data using the base revision's work contracts and timing policy. */
export function verifyResult(
  scenario: Scenario,
  result: Result,
  singleSeries = false
) {
  assert.notEqual(result.status, 'failed', 'Workload failed');
  assert.ok(
    result.attempts.length === 1 || result.attempts.length === 2,
    'Invalid attempt count'
  );
  const rounds: Assessment[] = [];
  for (const [
    index,
    {base, head, metrics, resources, workDeltas},
  ] of result.attempts.entries()) {
    assert.ok(base, 'No baseline');
    verifySeries(scenario, base);
    verifySeries(scenario, head);
    const work = compareWork(base.observations, head.observations);
    assert.deepEqual(
      workDeltas,
      Object.keys(work).length ? work : undefined,
      'Invalid work differences'
    );
    const expected = scenario.resources
      ? assessResources(scenario, base, head, pairs)
      : undefined;
    assert.deepEqual(resources, expected, 'Invalid resource classifications');
    const assessment = scenario.sample
      ? assess(scenario.product, base, head)
      : undefined;
    assert.deepEqual(metrics, assessment, 'Invalid metric classifications');
    if (index === 0) {
      const repeat =
        needsRepeat(assessment ?? {}, pairs) ||
        needsRepeat(expected ?? {}, pairs);
      assert.equal(
        result.attempts.length,
        repeat && !singleSeries ? 2 : 1,
        'Unexpected confirmation count'
      );
    }
    if (assessment) rounds.push(assessment);
  }
  const decision = verdict(result.attempts);
  assert.equal(result.status, decision.status, 'Invalid reported decision');
  if (!rounds.length) return decision.status;

  // A slowdown can coexist with an unresolved operation. Approval cannot
  // resolve a missing or inconsistent result on a different operation.
  for (const round of rounds.slice(1)) {
    assert.deepEqual(
      Object.keys(round),
      Object.keys(rounds[0]),
      'Different operations across confirmations'
    );
  }
  for (const name of Object.keys(rounds[0])) {
    if (
      rounds.some(
        (round) =>
          round[name].status === 'inconclusive' ||
          round[name].status !== rounds[0][name].status
      )
    )
      return 'inconclusive';
  }
  return decision.status;
}

export function verifyReport(
  report: Report,
  selection: Selection[],
  base: string,
  head: string,
  singleSeries = false
) {
  assert.equal(report.schemaVersion, 2, 'Expected current benchmark evidence');
  assert.equal(report.error, undefined);
  assert.equal(report.environment?.revision, head);
  assert.equal(report.environment?.dirty, false);
  for (const [side, id] of Object.entries({base, head})) {
    assert.deepEqual(report.inputs?.[side], {kind: 'commit', id, revision: id});
  }
  assert.equal(report.inputs?.pairs, pairs);
  const workload = report.inputs?.workload;
  assert.ok(
    workload &&
      typeof workload === 'object' &&
      'id' in workload &&
      typeof workload.id === 'string' &&
      /^[a-f0-9]{64}$/.test(workload.id),
    'Missing workload identity'
  );
  const names = selection.map((item) => item.name);
  assert.deepEqual(
    report.selection.map(({name, selected}) => ({name, selected})),
    selection.map(({name, selected}) => ({name, selected}))
  );
  assert.deepEqual(Object.keys(report.results).sort(), names.toSorted());
  const decisions = new Map<string, Verdict>();
  for (const item of selection) {
    const result = report.results[item.name];
    if (!item.selected) {
      assert.equal(result.status, 'skipped');
      assert.equal(result.attempts.length, 0);
      continue;
    }
    const scenario = registry.find((entry) => entry.name === item.name);
    assert.ok(scenario);
    try {
      decisions.set(item.name, verifyResult(scenario, result, singleSeries));
    } catch (error) {
      throw new Error('Invalid comparison for ' + item.name, {cause: error});
    }
  }
  assert.ok(decisions.size, 'Empty comparison');
  return decisions;
}
