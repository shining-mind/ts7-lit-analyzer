import assert from 'node:assert/strict';
import {compareSizes} from '../reporting/growth.js';
import {summarize} from '../statistics.js';
import {
  assess,
  classify,
  needsRepeat,
  type Assessment,
} from '../reporting/classification.js';
import type {CheckResult, Scenario, Series, Side} from '../types.js';
import {checkPairs, order} from './schedule.js';

export type Attempt = {head: Series; base?: Series; metrics?: Assessment};
export type Result = CheckResult & {attempts: Attempt[]};
function empty(): Series {
  return {samples: [], summary: {}, observations: {}};
}

function failure(phase: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return phase + ' — ' + message;
}

export async function execute(
  head: Scenario,
  base?: Scenario,
  pairs = 6
): Promise<Result> {
  const attempts: Attempt[] = [];
  let phase = 'preparation';
  try {
    if (base) {
      checkPairs(pairs);
      assert.equal(base.name, head.name);
      assert.equal(!!base.sample, !!head.sample, 'Different measurement modes');
      assert.equal(
        !!base.observe,
        !!head.observe,
        'Different observation modes'
      );
    }

    assert.ok(head.sample || head.observe, 'Missing workload');
    const sides: Side[] = base ? ['base', 'head'] : ['head'];
    const runs = base ? pairs : 5;
    const drivers = {base, head};
    const assessments: Assessment[] = [];

    for (let round = 0; round < 2; round++) {
      const current: Attempt = {head: empty(), ...(base && {base: empty()})};
      attempts.push(current);
      if (head.sample) {
        for (let index = 0; index < runs; index++) {
          for (const side of base ? order(index) : sides) {
            phase = side + ' session ' + (index + 1);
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

      if (failures.length) {
        return {attempts, status: 'failed', reason: failures.join('\n')};
      }

      if (!current.base)
        return {attempts, status: 'measured', reason: 'Workload checks passed'};
      if (!head.sample)
        return {
          attempts,
          status: 'inconclusive',
          reason: 'Observations only, no timing verdict',
        };

      phase = 'pairing';
      current.metrics = assess(head.product, current.base, current.head);
      assessments.push(current.metrics);
      const scaling =
        current.head.growth?.some((size) => size.investigate) ||
        current.base.growth?.some((size) => size.investigate);
      if (!needsRepeat(current.metrics, pairs) && !(scaling && pairs >= 4))
        break;
    }

    return {attempts, ...classify(assessments)};
  } catch (error) {
    return {attempts, status: 'failed', reason: failure(phase, error)};
  }
}
