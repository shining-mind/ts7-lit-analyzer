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

// Relative scheduling weights from the first hosted report. Multi-profile
// editor controls start several hosts per trial. These are not timing budgets.
const weights = new Map<string, number>([
  ['editor-batch', 16],
  ['editor-consumers', 11],
  ['editor-navigation', 10],
  ['editor-catalog', 10],
  ['editor-typing', 9],
  ['editor', 9],
  ['editor-discovery', 5],
  ['cli-batch', 5],
  ['memory', 4],
  ['memory-sustained', 3],
  ['metadata', 2],
  ['cli-reference', 2],
  ['cli-scope', 2],
  ['cli', 2],
  ['large-edit', 2],
  ['large-member', 2],
]);
const groupCapacity = 29;

/** Partition only the PR selection. Each scenario keeps its own serial trials. */
export function measurementGroups(selection: Selection[]) {
  const selected = selection.filter((item) => item.selected);
  assert.ok(selected.length, 'Empty PR selection');
  const work = selected.map(({name}) => ({
    name,
    weight: weights.get(name) ?? 1,
  }));
  const total = work.reduce((sum, item) => sum + item.weight, 0);
  const count = Math.min(4, Math.ceil(total / groupCapacity), selected.length);
  const groups = Array.from({length: count}, (_, index) => ({
    id: index + 1,
    cost: 0,
  }));
  const owners = new Map<string, number>();
  const largestFirst = work.toSorted((a, b) => b.weight - a.weight);
  const seeds = largestFirst
    .filter((item) => required.includes(item.name))
    .slice(0, count);
  for (const item of [...seeds, ...largestFirst]) {
    if (owners.has(item.name)) continue;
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
