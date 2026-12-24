import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripVTControlCharacters} from 'node:util';

const [mocha, host, node, services] = process.argv.slice(2);
assert.ok(services, 'Expected Mocha, full host, Node and services log paths');
const lines = (path) =>
  stripVTControlCharacters(readFileSync(path, 'utf8')).split(/\r?\n/);
const baseline = lines(mocha)
  .filter((line) => /^    ✔ /.test(line))
  .map((line) =>
    line
      .trim()
      .replace(/^✔ /, '')
      .replace(/ \(\d+ms\)$/, '')
  );
assert.equal(baseline.length, 188);
assert.equal(new Set(baseline).size, baseline.length);

function read(path, expected) {
  const cases = lines(path)
    .filter((line) => line.startsWith('PROBE case '))
    .map((line) => JSON.parse(line.slice('PROBE case '.length)));
  assert.deepEqual(cases.map((item) => item[1]).sort(), [...baseline].sort());
  const passed = cases.filter((item) => item[2] === 'passed');
  assert.equal(passed.length, expected);
  return passed.map(([file, , , name]) => file + ' > ' + name).sort();
}

const full = read(host, 188);
const portable = read(node, 153);
const desktop = read(services, 35);
assert.deepEqual([...portable, ...desktop].sort(), full);
console.log(
  'All 188 Mocha names matched. The 153 Node and 35 host cases form a disjoint partition.'
);
