import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir = '.test-dist/experiment/';
const trials = JSON.parse(readFileSync(dir + 'trials.json', 'utf8'));
assert.equal(trials.length, 54);
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[2] + sorted[3]) / 2;
};
for (const group of ['focus', 'serial', 'parallel']) {
  let ref;
  const names = ['node', 'vitest', 'rstest'];
  const results = [];
  let tests;
  for (const name of names) {
    const values = trials.filter((t) => t.name === name && t.group === group);
    const times = values.map((t) => t.ms);
    assert.equal(times.length, 6);
    for (const t of values) {
      const log = readFileSync(
        dir + group + '-' + name + '-' + t.round + '.log',
        'utf8'
      );
      const lines = log.split('\n');
      const testNames = lines
        .filter((line) =>
          name === 'node'
            ? line.startsWith('✔ ')
            : name === 'vitest'
              ? line.startsWith(' ✓ ') && line.includes(' > ')
              : /^  ✓ /.test(line)
        )
        .map((line) =>
          line
            .replace(/^(?:✔ | ✓ .*? > |  ✓ )/, '')
            .replace(/ \(?[\d.]+ms\)?$/, '')
        )
        .sort();
      assert.equal(testNames.length, t.count);
      tests ??= testNames;
      assert.deepEqual(testNames, tests);
    }
    ref ??= times;
    const m = median(times);
    results.push({
      group,
      name,
      median: m.toFixed(1),
      MAD: median(times.map((n) => Math.abs(n - m))).toFixed(1),
      min: Math.min(...times).toFixed(1),
      max: Math.max(...times).toFixed(1),
      pairedPercent: median(
        times.map((x, i) => (x / ref[i] - 1) * 100)
      ).toFixed(1),
    });
  }
  console.table(results);
}
