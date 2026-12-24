import assert from 'node:assert/strict';
import type {Selection} from '../performance/types.js';
import {select} from '../performance/runner/selection.js';

const required = [
  'cli-reference',
  'cli-catalog',
  'editor-catalog',
  'cli-batch',
  'editor-typing',
];

/** Keep the same registry order and affected paths as perf:compare --affected --list. */
export function pullRequestSelection(changed: string[]) {
  const preview = select({names: [], changed});
  const names = new Set(preview.map((item) => item.name));
  assert.equal(names.size, preview.length, 'Duplicate performance scenario');
  assert.ok(
    !names.has('legacy-cli-compare'),
    'Historical comparisons must stay manual'
  );
  for (const name of required) {
    assert.ok(names.has(name), 'Missing mandatory scenario ' + name);
  }

  return preview.map((item) => {
    if (!required.includes(item.name)) return item;
    return {
      ...item,
      selected: true,
      reason: item.selected
        ? 'Required for full PR checks and affected. ' + item.reason
        : 'Required for full PR checks',
    };
  });
}

// Relative costs per attempt from hosted PR runs, excluding confirmations.
// They affect scheduling only. Every scenario runs at least once.
export const maxGroups = 6;
const weights = new Map<string, number>([
  ['editor-navigation', 20],
  ['editor-consumers', 19],
  ['editor-typing', 16],
  ['editor-batch', 13],
  ['editor', 12],
  ['editor-catalog', 12],
  ['cli-batch', 11],
  ['memory-sustained', 11],
  ['memory', 8],
  ['editor-discovery', 8],
  ['cli-reference', 6],
  ['metadata', 5],
  ['cli-catalog', 4],
  ['large-member', 3],
  ['large-edit', 3],
  ['cli-scope', 3],
  ['cli', 3],
  ['edit', 2],
  ['large', 2],
]);
const groupCapacity = 28;

/** Partition only the PR selection. Each scenario keeps its own serial trials. */
export function measurementGroups(selection: Selection[]) {
  const selected = selection.filter((item) => item.selected);
  assert.ok(selected.length, 'Empty PR selection');
  const work = selected.map(({name}) => ({
    name,
    weight: weights.get(name) ?? 1,
  }));
  const total = work.reduce((sum, item) => sum + item.weight, 0);
  const count = Math.min(
    maxGroups,
    Math.ceil(total / groupCapacity),
    selected.length
  );
  const groups = Array.from({length: count}, (_, index) => ({
    id: index + 1,
    cost: 0,
  }));
  const owners = new Map<string, number>();
  const largestFirst = work.toSorted((a, b) => b.weight - a.weight);
  for (const item of largestFirst) {
    const lightest = groups.reduce((a, b) => (a.cost <= b.cost ? a : b));
    lightest.cost += item.weight;
    owners.set(item.name, lightest.id);
  }
  return groups.map((group) =>
    selection.map((item) => {
      if (!item.selected || owners.get(item.name) === group.id) return item;
      return {
        ...item,
        selected: false,
        reason: 'Measured in group ' + owners.get(item.name),
      };
    })
  );
}
