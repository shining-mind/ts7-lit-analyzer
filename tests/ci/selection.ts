import assert from 'node:assert/strict';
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
