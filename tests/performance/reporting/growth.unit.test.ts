import {expect, test} from 'vitest';
import {compareSizes, scales} from './growth.js';

test('growth reports input sizes and respects both investigation thresholds', () => {
  const sizes = scales('one', 'four', 4, ['read']);
  const growth = (a: number, b: number) =>
    compareSizes(
      {
        'one.read': {medianMs: a, madMs: 0},
        'four.read': {medianMs: b, madMs: 0},
      },
      sizes
    )[0];
  expect(growth(0, 4)).toMatchObject({ratio: null, investigate: false});
  expect(growth(0.1, 1.9).investigate).toBe(false);
  expect(growth(1, 10).investigate).toBe(false);
  expect(growth(1, 11)).toMatchObject({
    ratio: 11,
    deltaMs: 10,
    investigate: true,
  });
  expect(() => compareSizes({}, sizes)).toThrow('Missing size control');
});
