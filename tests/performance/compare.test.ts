import assert from 'node:assert/strict';
import {test} from 'vitest';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {withBuilds} from './runner/revisions.js';
import {endpoint} from './runner/inputs.js';
import {compare} from './study.js';
import {pairedDeltas} from './statistics.js';

test('alternates revisions with the same trial index and keeps counters out of timings', () => {
  const calls: [string, boolean, number][] = [];
  const result = compare('large-edit', 4, (side, counters, index) => {
    calls.push([side, counters, index]);
    if (counters) return {rootOnly: {requestCount: 123}};
    return {rootOnly: [index + 1]};
  });

  assert.deepEqual(calls, [
    ['base', false, 0],
    ['head', false, 0],
    ['head', false, 1],
    ['base', false, 1],
    ['base', false, 2],
    ['head', false, 2],
    ['head', false, 3],
    ['base', false, 3],
    ['base', true, 0],
    ['head', true, 0],
  ]);
  assert.deepEqual(result.samples.base, result.samples.head);
  assert.equal(result.summary.head.rootOnly.medianMs, 2.5);
  assert.equal(result.counters.base?.rootOnly.requestCount, 123);
});

test('computes paired changes from session medians before aggregating', () => {
  const inputs = {base: [1, 10, 100, 1000], head: [2, 20, 90, 900]};
  const result = compare('parser', 4, (side, counters, index) => {
    assert.equal(counters, false);
    const time = inputs[side][index];
    return {parse: [time, time, 2000]};
  });

  assert.deepEqual(result.changes.parse, {deltaMs: -4.5, deltaPercent: 45});
  assert.equal(result.summary.head.parse.p95Ms, 2000);
  assert.deepEqual(result.counters, {});
});

test('a zero reference time makes the percentage unavailable', () => {
  assert.deepEqual(pairedDeltas([{query: [0]}], [{query: [1]}]), {
    query: {deltaMs: 1, deltaPercent: null},
  });
});

test('rejects unbalanced schedules and incomparable operations', () => {
  for (const pairs of [0, -2, 1, 3, 2.5, NaN, Infinity]) {
    assert.throws(
      () => compare('template', pairs, () => assert.fail()),
      /--pairs/
    );
  }

  const base = [{query: [1]}];
  for (const head of [[], [{other: [1]}], [{query: [1, 2]}]]) {
    assert.throws(() => pairedDeltas(base, head));
  }
});

test('a failed workload aborts the comparison', () => {
  let calls = 0;
  assert.throws(
    () =>
      compare('template', 2, () => {
        calls++;
        throw new Error('unexpected diagnostic');
      }),
    /unexpected diagnostic/
  );
  assert.equal(calls, 1);
});

test('each build loads its own discovery engine and cleans up on failure', async () => {
  const paths: string[] = [];
  const failure = new Error('stop after checking builds');
  const current = endpoint();
  await assert.rejects(
    withBuilds({base: current, head: current}, ['core'], async ({roots}) => {
      const base = resolve(roots.base, 'tests/performance/trial.ts');
      const head = resolve(roots.head, 'tests/performance/trial.ts');
      assert.notEqual(base, head);
      for (const file of [
        'trial.ts',
        'large.ts',
        '../helpers/discovery-project.ts',
        '../project-builder.ts',
        '../fixtures/reference/apps/catalog/src/selection-total.ts',
        '../scenarios/catalog.ts',
        'registry.ts',
      ]) {
        const source = readFileSync(resolve(import.meta.dirname, file));
        assert.deepEqual(readFileSync(resolve(dirname(base), file)), source);
        assert.deepEqual(readFileSync(resolve(dirname(head), file)), source);
      }
      for (const trial of [base, head]) {
        const packages = resolve(dirname(trial), '../../packages');
        const core = resolve(packages, 'analyzer-core/dist/index.js');
        const discovery = resolve(
          packages,
          'cem-analyzer-ts7/dist/embedded.js'
        );
        const embedded = resolve(
          packages,
          'analyzer-core/node_modules/@ts7-lit-analyzer/cem-analyzer-ts7/dist/embedded.js'
        );
        assert.equal(realpathSync(embedded), realpathSync(discovery));
        assert.ok(existsSync(core));
        paths.push(trial, core, discovery);
      }

      throw failure;
    }),
    (error) => error === failure
  );
  for (const path of paths) {
    assert.equal(existsSync(path), false);
  }
});
