import assert from 'node:assert/strict';
import type {Summary} from '../statistics.js';

export type Scale = {small: string; large: string; factor: number};

export function compareSizes(summary: Summary, sizes: readonly Scale[]) {
  return sizes.map(({small, large, factor}) => {
    assert.ok(
      summary[small] && summary[large],
      'Missing size control ' + small + ' or ' + large
    );
    const start = summary[small].medianMs;
    const end = summary[large].medianMs;
    const ratio = start === 0 ? null : end / start;
    const deltaMs = end - start;
    return {
      small,
      large,
      factor,
      ratio,
      deltaMs,
      investigate: factor === 4 && ratio !== null && ratio > 10 && deltaMs > 2,
    };
  });
}

export function scales(
  small: string,
  large: string,
  factor: number,
  operations: string[]
): Scale[] {
  return operations.map((operation) => ({
    small: small + '.' + operation,
    large: large + '.' + operation,
    factor,
  }));
}
