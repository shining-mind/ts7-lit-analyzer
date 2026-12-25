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
      assert.ok(
        typeof work.reads === 'number' && work.reads >= 0,
        'Invalid reads'
      );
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

test('one reporting series preserves all pairs without confirming a signal', async () => {
  const driver = control(150);
  const once = await execute(driver, control(100), pairs, undefined, true);
  expect(once.attempts).toHaveLength(1);
  expect(once.attempts[0].head.samples).toHaveLength(pairs);
  expect(once.attempts[0].metrics?.open.status).toBe('regression');
  expect(verifyResult(driver, once, true)).toBe('inconclusive');
  expect(() => verifyResult(driver, once)).toThrow('confirmation count');
  const confirmed = await execute(driver, control(100));
  expect(verifyResult(driver, confirmed)).toBe('regression');
  expect(() => verifyResult(driver, confirmed, true)).toThrow(
    'confirmation count'
  );
  once.attempts[0].workDeltas!.reads.delta = 5;
  expect(() => verifyResult(driver, once, true)).toThrow(
    'Invalid work differences'
  );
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
    result.attempts[0][side]!.observations.reads = -1;
    expect(() => verifyResult(scenario, result)).toThrow('Invalid reads');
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

function tails(repeats: number, votes: number[], value = 40): Scenario {
  let round = -1;
  return {
    ...control(10),
    sample(index) {
      if (index === 0) round++;
      const tail = index < votes[round] ? value : 20;
      return {warm: [...Array<number>(repeats - 2).fill(10), tail, tail]};
    },
  };
}

test.each([
  [19, [6, 6], 40, 'inconclusive'],
  [20, [5, 4], 40, 'inconclusive'],
  [20, [4, 5], 12, 'inconclusive'],
  [20, [5, 5], 40, 'regression'],
  [20, [5, 5], 12, 'improved'],
] as const)(
  'p95 with %i repeats and %j agreeing pairs at %i',
  async (size, votes, ms, status) => {
    const head = tails(size, [...votes], ms);
    const result = await execute(head, tails(size, [0, 0]));
    expect(result.attempts).toHaveLength(2);
    expect(result.status).toBe(status);
    expect(verifyResult(head, result)).toBe(status);
  }
);

test('one burst in each series of seven keypresses cannot confirm a regression', async () => {
  const driver = (burst: boolean, slow = false): Scenario => ({
    ...control(slow ? 140 : 100),
    sample: (i) => ({
      open: [slow ? 140 : 100],
      keypress:
        burst && i === 2 ? [2, 2, 2, 2, 10, 12, 14] : Array<number>(7).fill(2),
    }),
  });
  const result = await execute(driver(true), driver(false));
  expect(result.attempts).toHaveLength(2);
  expect(result.attempts[0].metrics?.keypress?.tailPercent).toBe(400);
  expect(result.status).toBe('inconclusive');
  expect(() =>
    verifyResult(driver(true), {...result, status: 'regression'})
  ).toThrow('Invalid reported decision');

  const mixed = await execute(driver(true, true), driver(false));
  expect(mixed.status).toBe('regression');
  expect(verifyResult(driver(true, true), mixed)).toBe('inconclusive');
});
