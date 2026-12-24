import type {Side} from '../types.js';

export function checkPairs(pairs: number) {
  if (!Number.isSafeInteger(pairs) || pairs < 2 || pairs % 2 !== 0) {
    throw new Error('--pairs must be an even integer of at least 2');
  }
}

export function order(index: number): Side[] {
  return index % 2 ? ['head', 'base'] : ['base', 'head'];
}
