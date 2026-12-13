import assert from 'node:assert/strict';
import {test} from 'node:test';
import {summarize} from './statistics.mjs';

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

test('rejects missing operations, uneven groups and non-finite times', () => {
  for (const sample of [{}, {cold: [1, 2]}, {cold: [NaN]}]) {
    assert.throws(() => summarize([{cold: [1]}, sample]));
  }
});
