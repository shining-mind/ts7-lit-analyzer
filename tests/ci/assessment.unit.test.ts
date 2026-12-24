import assert from 'node:assert/strict';
import {expect, test} from 'vitest';
import {execute} from '../performance/runner/execute.js';
import {exitCode, type Report} from '../performance/reporting/report.js';
import {summarize} from '../performance/statistics.js';
import type {Scenario} from '../performance/types.js';
import {pairs, verifyReport, verifyResult} from './assessment.js';

function control(ms: number, noisy = false): Scenario {
  return {
    name: 'timing',
    product: 'editor',
    workload: 'Fixture',
    sample: (index) => ({open: [ms], warm: [noisy && index % 2 ? 40 : 10]}),
    observe: () => ({reads: 1}),
    verify(samples, work) {
      assert.equal(work.reads, 1, 'Unexpected reads');
      return summarize(samples);
    },
  };
}

test.each([
  [100, 'stable'],
  [60, 'improved'],
  [140, 'regression'],
] as const)(
  'assessment replays %s ms with the shared policy',
  async (ms, expected) => {
    const scenario = control(ms);
    const result = await execute(scenario, control(100));
    expect(
      exitCode({
        schemaVersion: 1,
        command: [],
        selection: [],
        results: {timing: result},
      })
    ).toBe(0);
    expect(verifyResult(scenario, JSON.parse(JSON.stringify(result)))).toBe(
      expected
    );
  }
);

test('a regression in one operation cannot waive uncertainty in another', async () => {
  const scenario = control(140, true);
  const result = await execute(scenario, control(100));
  expect(result.status).toBe('regression');
  expect(verifyResult(scenario, result)).toBe('inconclusive');
});

test('assessment rejects changed verdicts, unconfirmed regressions and missing evidence', async () => {
  const scenario = control(140);
  const result = await execute(scenario, control(100));
  expect(() => verifyResult(scenario, {...result, status: 'stable'})).toThrow(
    'Invalid reported decision'
  );
  expect(() =>
    verifyResult(scenario, {...result, attempts: result.attempts.slice(0, 1)})
  ).toThrow('confirmation count');
  expect(() => verifyResult(scenario, {...result, attempts: []})).toThrow(
    'attempt count'
  );
  result.attempts[0].head.samples.pop();
  expect(() => verifyResult(scenario, result)).toThrow();
});

test.each(['head', 'base'] as const)(
  'invalid %s work blocks an otherwise faster result',
  async (side) => {
    const scenario = control(60);
    const result = await execute(scenario, control(100));
    result.attempts[0][side]!.observations.reads = 2;
    expect(() => verifyResult(scenario, result)).toThrow('Unexpected reads');
  }
);

test('a memory observation cannot be interpreted as stable timing', async () => {
  const memory: Scenario = {
    name: 'memory',
    product: 'core',
    workload: 'RSS',
    observe: () => ({rss: 200}),
  };
  expect(verifyResult(memory, await execute(memory, memory))).toBe(
    'inconclusive'
  );
});

test('assessment binds the two commit identities and the exact scenario set', async () => {
  const head = 'a'.repeat(40);
  const base = 'b'.repeat(40);
  const commit = (id: string) => ({id, kind: 'commit', revision: id});
  const driver: Scenario = {
    name: 'cli-reference',
    product: 'cli',
    workload: 'fixture',
    sample: () => ({run: [30]}),
  };
  const selection = [
    {
      name: driver.name,
      product: driver.product,
      workload: driver.workload,
      selected: true,
      reason: 'required',
    },
  ];
  const report: Report = {
    schemaVersion: 2,
    command: [],
    selection,
    environment: {
      revision: head,
      dirty: false,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      typescript: '7.1.0-beta',
      cpu: 'fixture',
      repeats: 20,
      largeEditRepeats: 4,
    },
    inputs: {
      base: commit(base),
      head: commit(head),
      pairs,
      workload: {id: 'c'.repeat(64)},
    },
    results: {[driver.name]: await execute(driver, driver, pairs)},
  };
  expect(verifyReport(report, selection, base, head).get(driver.name)).toBe(
    'stable'
  );
  expect(() =>
    verifyReport({...report, schemaVersion: 1}, selection, base, head)
  ).toThrow('current benchmark');
  expect(() => verifyReport(report, selection, head, base)).toThrow();
  expect(() =>
    verifyReport({...report, results: {}}, selection, base, head)
  ).toThrow();
  expect(() =>
    verifyReport(
      {...report, selection: selection.concat(selection)},
      selection,
      base,
      head
    )
  ).toThrow();
});
