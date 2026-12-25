import {expect, test} from 'vitest';
import {verifyResult} from '../../ci/assessment.js';
import {execute} from '../runner/execute.js';
import type {Scenario} from '../types.js';
import {memoryMetrics, sustained} from '../memory.js';
import {render, type Report} from './report.js';
import {readReport} from './replay.js';

const mib = 1024 ** 2;
function driver(sizes: number[], speed?: number): Scenario {
  let index = 0;
  return {
    name: 'memory',
    product: 'core',
    workload: 'test',
    ...(speed && {sample: () => ({run: [speed]})}),
    resources: {
      collect: () => ({bytes: sizes[index++ % sizes.length] * mib}),
      metrics: (data) => ({'afterWork.driver.rss': Number(data.bytes)}),
    },
  };
}
test.each([
  [[102], 'stable', 1],
  [[130], 'regression', 2],
  [[70], 'improved', 2],
  [[65, 135], 'inconclusive', 2],
  [
    [130, 130, 130, 130, 130, 130, 100, 100, 100, 100, 100, 100],
    'inconclusive',
    2,
  ],
] as const)(
  'compares resource samples %j independently',
  async (sizes, status, count) => {
    const scenario = driver([...sizes]);
    const result = await execute(scenario, driver([100]));
    expect(result.attempts).toHaveLength(count);
    expect(result.status).toBe(status);
    expect(result.attempts[0].metrics).toBeUndefined();
    expect(verifyResult(scenario, result)).toBe(status);
  }
);
test('a resource regression survives faster timings and replay', async () => {
  const scenario = driver([140], 2);
  const result = await execute(scenario, driver([100], 10));
  expect(verifyResult(scenario, result)).toBe('regression');
  expect(result.attempts[0].metrics?.run.status).toBe('improved');
  const report: Report = {
    schemaVersion: 2,
    command: [],
    selection: [],
    results: {memory: result},
  };
  for (const format of ['markdown', 'terminal'] as const) {
    const text = render(readReport(render(report, 'json')), format);
    expect(text).toContain('afterWork.driver.rss');
    expect(text).toContain('+40%');
  }
  result.attempts[0].base!.resources!.pop();
  expect(() => verifyResult(scenario, result)).toThrow('Missing resource');
});
test('a single trial only measures and incompatible or absent samples fail', async () => {
  const scenario = driver([100]);
  expect((await execute(scenario)).status).toBe('measured');
  expect((await execute(driver([]), scenario)).status).toBe('failed');
  const changed = driver([100]);
  changed.resources!.collect = () => ({different: 1});
  expect((await execute(scenario, changed)).status).toBe('failed');
  expect((await execute(scenario, driver([100]), 2)).status).toBe(
    'inconclusive'
  );
});
test('sustained evidence requires live checkpoints and child disposal', () => {
  const point = {heapUsed: 1, rss: 2, nativeRss: 3};
  const trial = {
    spawned: 1,
    remainingChildren: 0,
    samples: {cycle0: point, cycle20: point, afterWork: point, disposed: {}},
  };
  const values = (data: unknown) =>
    memoryMetrics(sustained, {'memory-sustained': data});
  expect(Object.keys(values(trial))).toHaveLength(9);
  expect(() => values({...trial, remainingChildren: 1})).toThrow('outlived');
  expect(() =>
    values({...trial, samples: {...trial.samples, cycle20: null}})
  ).toThrow('Missing checkpoint');
});
