import {expect, test} from 'vitest';
import {controls} from './controls.js';

test('size controls alternate independently of stable result keys and instrumentation', () => {
  const order: string[] = [];
  const suite = controls(
    ['one', 'four'].map((label) => ({
      label,
      sample: () => {
        order.push(label);
        return {warm: [1, 2], cold: [3]};
      },
      observe: () => {
        order.push('observe ' + label);
        return {reads: 2};
      },
    }))
  );
  const first = suite.sample(0);
  const second = suite.sample(1);
  expect(Object.keys(first)).toEqual([
    'one.warm',
    'one.cold',
    'four.warm',
    'four.cold',
  ]);
  expect(Object.keys(second)).toEqual(Object.keys(first));
  expect(order).toEqual(['one', 'four', 'four', 'one']);
  expect(suite.observe()).toEqual({one: {reads: 2}, four: {reads: 2}});
  expect(order.slice(4)).toEqual(['observe one', 'observe four']);
});
