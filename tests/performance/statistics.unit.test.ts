import assert from 'node:assert/strict';
import {test} from 'vitest';
import {medianAndMad, summarize} from './statistics.js';

test('summarizes independent session medians and the pooled warm tail', () => {
  const samples = [1, 2, 3, 4, 5].map((value) => ({
    cold: [value],
    warm: [...Array(11).fill(value), ...Array(9).fill(100 + value)],
  }));

  assert.deepEqual(summarize(samples), {
    cold: {medianMs: 3, madMs: 1},
    warm: {medianMs: 3, madMs: 1, p95Ms: 105},
  });
});

test('allows finite signed observations after GC', () => {
  assert.deepEqual(medianAndMad([-4096, 0, 4096]), {median: 0, mad: 4096});
  for (const values of [[], [NaN], [Infinity], [-Infinity]])
    assert.throws(() => medianAndMad(values));
});

test('rejects missing operations, uneven groups and invalid times', () => {
  for (const sample of [{}, {cold: [1, 2]}, {cold: [NaN]}, {cold: [-1]}]) {
    assert.throws(() => summarize([{cold: [1]}, sample]));
  }
});
