import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  existsSync,
  readdirSync,
  mkdtempSync,
} from 'node:fs';
import {dirname} from 'node:path';
import assert from 'node:assert/strict';
const dir = '.test-dist/experiment/';
const read = (f) => readFileSync(dir + f, 'utf8');
const runs = JSON.parse(read('trials.json'));
const suites = ['node', 'vitest', 'rstest'];
let expected;
const sizes = {serial: 71, cli: 24, rules: 328, spy: 3};
for (const name of suites) {
  const seen = new Set();
  for (const [group, count] of Object.entries(sizes)) {
    const file = group + '-' + name + (group === 'serial' ? '-0' : '') + '.log';
    const lines = read(file).split('\n');
    const pattern = {
      node: /^✔ (.*) \([\d.]+ms\)/,
      vitest: /^ ✓ .*? > (.*) [\d.]+m?s/,
      rstest: /^  ✓ (.*) \([\d.]+m?s\)/,
    }[name];
    const titles = lines
      .map((line) => line.match(pattern)?.[1])
      .filter(Boolean);
    assert.equal(titles.length, count);
    for (const title of titles) seen.add(title);
  }
  expected ??= seen;
  assert.equal(seen.size, 414);
  assert.deepEqual(seen, expected);
}
for (const [file, count] of [
  ['large.json', 6],
  ['controls.json', 15],
]) {
  const controls = JSON.parse(read(file));
  assert.equal(controls.length, count);
  assert.ok(controls.every((result) => result.ok));
}
const header = [
  '# Runner measurements for #38',
  '',
  'Matched 414 unique test names per runner. Six fresh processes per cell in balanced order. Times in milliseconds include runner startup. Packages were built before measurement.',
  '',
  '| Suite | Runner | Median | MAD | Min | Max | Paired change from Node |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
];
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  assert.equal(sorted.length, 6);
  return (sorted[2] + sorted[3]) / 2;
};
for (const group of ['focus', 'serial', 'parallel']) {
  let ref;
  for (const name of suites) {
    const times = runs
      .filter((t) => t.name === name && t.group === group)
      .map((t) => t.ms);
    ref ??= times;
    const m = median(times);
    const stats = [
      m,
      median(times.map((n) => Math.abs(n - m))),
      Math.min(...times),
      Math.max(...times),
      median(times.map((x, i) => (x / ref[i] - 1) * 100)),
    ];
    header.push(
      '| ' +
        group +
        ' | ' +
        name +
        ' | ' +
        stats.map((n) => n.toFixed(1)).join(' | ') +
        '% |'
    );
  }
}
writeFileSync(dir + 'report.md', header.join('\n') + '\n');
if (process.argv.includes('--archive-copies')) {
  const rules = 'packages/analyzer-core/src/template/rules';
  const sources = new Set([
    ...JSON.parse(read('list.json')),
    'packages/analyzer-cli/test/project.test.ts',
    'packages/cem-analyzer-ts7/test/tagged-templates.test.ts',
    ...readdirSync(rules)
      .map((name) => rules + '/' + name + '/rule.test.ts')
      .filter((f) => existsSync(f)),
  ]);
  assert.equal(sources.size, 34);
  const folder = mkdtempSync(dir + 'copies-');
  for (const name of ['vitest', 'rstest']) {
    const files = [...sources].map((f) =>
      f.replace('.test.ts', '.' + name + '.test.ts')
    );
    files.push('packages/analyzer-core/test/rule-fixture.' + name + '.ts');
    for (const file of files) {
      const target = folder + '/' + file;
      mkdirSync(dirname(target), {recursive: true});
      renameSync(file, target);
    }
  }
  for (const name of suites) {
    for (const variant of ['one', 'two', 'fail', 'helper', 'missing']) {
      const file = variant + '.' + name + '.test.ts';
      renameSync('runner-controls/' + file, folder + '/' + file);
    }
  }
}
