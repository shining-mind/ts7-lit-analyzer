import assert from 'node:assert/strict';
import {compareSizes} from '../reporting/growth.js';
import {summarize} from '../statistics.js';
import {
  assess,
  classify,
  needsRepeat,
  type Assessment,
} from '../reporting/classification.js';
import type {CheckResult, Decision, Scenario, Series, Side} from '../types.js';
import {
  assessResources,
  resourceValues,
  type ResourceAssessment,
} from '../reporting/resources.js';
import {checkPairs, order} from './schedule.js';

export type Attempt = {
  head: Series;
  base?: Series;
  metrics?: Assessment;
  resources?: ResourceAssessment;
};
export type Result = CheckResult & {attempts: Attempt[]};
function empty(): Series {
  return {samples: [], summary: {}, observations: {}};
}

function failure(phase: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return phase + ' — ' + message;
}

export function verdict(attempts: Attempt[]): Decision {
  const timing =
    attempts[0].metrics && classify(attempts.map((item) => item.metrics!));
  if (!attempts[0].resources)
    return (
      timing ?? {
        status: 'inconclusive',
        reason: 'Observations only, no timing verdict',
      }
    );
  const first = Object.keys(attempts[0].resources);
  for (const item of attempts)
    assert.deepEqual(
      Object.keys(item.resources!),
      first,
      'Resource scopes changed across attempts'
    );
  const memory = first.map(
    (name) =>
      classify(attempts.map((item) => ({[name]: item.resources![name]}))).status
  );
  if (memory.includes('inconclusive') || timing?.status === 'inconclusive')
    return {
      status: 'inconclusive',
      reason: 'Unresolved resource or timing evidence',
    };
  if (memory.includes('regression'))
    return {
      status: 'regression',
      reason: 'Confirmed memory increase at the same checkpoint',
    };
  if (timing?.status === 'regression') return timing;
  if (memory.includes('improved'))
    return {status: 'improved', reason: 'Confirmed memory reduction'};
  return (
    timing ?? {
      status: 'stable',
      reason: 'All resource changes within tolerance',
    }
  );
}

export async function execute(
  head: Scenario,
  base?: Scenario,
  pairs = 6,
  progress?: (round: number, phase: string) => void
): Promise<Result> {
  const attempts: Attempt[] = [];
  let phase = 'preparation';
  try {
    if (base) {
      checkPairs(pairs);
      assert.equal(base.name, head.name);
      assert.equal(!!base.sample, !!head.sample, 'Different measurement modes');
      assert.equal(
        !!base.resources,
        !!head.resources,
        'Different resource modes'
      );
      assert.equal(
        !!base.observe,
        !!head.observe,
        'Different observation modes'
      );
    }

    assert.ok(
      head.sample || head.observe || head.resources,
      'Missing workload'
    );
    const sides: Side[] = base ? ['base', 'head'] : ['head'];
    const runs = base ? pairs : 5;
    const drivers = {base, head};

    for (let round = 0; round < 2; round++) {
      const current: Attempt = {head: empty(), ...(base && {base: empty()})};
      attempts.push(current);
      if (head.sample) {
        for (let index = 0; index < runs; index++) {
          for (const side of base ? order(index) : sides) {
            phase = side + ' session ' + (index + 1);
            progress?.(round + 1, phase + '/' + runs);
            const sample = await drivers[side]!.sample!(index);
            current[side]!.samples.push(sample);
          }
        }
      }

      // Keep diagnostic timings from both sides even when the first work
      // contract fails. Only verified observations may lead to a verdict.
      if (head.sample) {
        for (const side of sides) {
          phase = side + ' samples';
          const series = current[side]!;
          series.summary = summarize(series.samples);
        }
      }

      // Check both revisions even when the baseline already exceeds a budget.
      const failures: string[] = [];
      for (const side of sides) {
        const driver = drivers[side]!;
        const series = current[side]!;
        try {
          phase = side + ' observations';
          if (driver.observe) {
            progress?.(round + 1, phase);
            series.observations = await driver.observe();
            assert.ok(
              Object.keys(series.observations).length,
              'Missing work observations'
            );
          }

          phase = side + ' checks';
          if (driver.verify) {
            series.summary = driver.verify(series.samples, series.observations);
          }
          if (driver.sizes) {
            series.growth = compareSizes(series.summary, driver.sizes);
          }
        } catch (error) {
          failures.push(failure(phase, error));
        }
      }

      if (head.resources && !failures.length) {
        const count = base ? pairs : 1;
        for (let index = 0; index < count; index++) {
          for (const side of base ? order(index) : sides) {
            phase = side + ' resource trial ' + (index + 1);
            progress?.(round + 1, phase + '/' + count);
            const observations = await drivers[side]!.resources!.collect();
            (current[side]!.resources ??= []).push(observations);
          }
        }
        phase = 'resource evidence';
        if (current.base)
          current.resources = assessResources(
            head,
            current.base,
            current.head,
            pairs
          );
        else resourceValues(head, current.head, 1);
      }

      if (failures.length) {
        return {attempts, status: 'failed', reason: failures.join('\n')};
      }

      if (!current.base)
        return {attempts, status: 'measured', reason: 'Workload checks passed'};

      phase = 'pairing';
      if (head.sample)
        current.metrics = assess(head.product, current.base, current.head);
      const scaling =
        current.head.growth?.some((size) => size.investigate) ||
        current.base.growth?.some((size) => size.investigate);
      if (
        !needsRepeat(current.metrics ?? {}, pairs) &&
        !needsRepeat(current.resources ?? {}, pairs) &&
        !(scaling && pairs >= 4)
      )
        break;
    }

    return {attempts, ...verdict(attempts)};
  } catch (error) {
    return {attempts, status: 'failed', reason: failure(phase, error)};
  }
}
