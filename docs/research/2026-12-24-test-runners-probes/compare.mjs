import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';

const out = '.test-dist/experiment/';
const files = JSON.parse(readFileSync(out + 'list.json', 'utf8'));
const trials = [];
const orders = ['nvr', 'vrn', 'rnv', 'rvn', 'nrv', 'vnr'];
const env = {...process.env, NO_COLOR: '1', CI: '1'};
delete env.FORCE_COLOR;
const names = {n: 'node', v: 'vitest', r: 'rstest'};

function run(key, group, workers, round) {
  const selected = group === 'focus' ? [files[1]] : files;
  const name = names[key];
  const paths = selected.map((file) =>
    file.replace('.test.ts', '.' + name + '.test.ts')
  );
  const args =
    key === 'n'
      ? [
          '--test',
          '--test-reporter=spec',
          '--test-concurrency=' + workers,
          ...selected,
        ]
      : [
          key === 'v'
            ? 'node_modules/vitest/vitest.mjs'
            : 'node_modules/@rstest/core/bin/rstest.js',
          'run',
          '--pool',
          'forks',
          '--isolate',
          key === 'v' ? '--maxWorkers' : '--pool.maxWorkers',
          String(workers),
          '--reporter',
          'verbose',
          ...paths,
        ];
  const start = performance.now();
  const p = spawnSync(process.execPath, args, {
    env,
    encoding: 'utf8',
    timeout: 45000,
  });
  const ms = performance.now() - start;
  const log = p.stdout + '\n' + p.stderr;
  const id = [group, name, round].join('-');
  writeFileSync(out + id + '.log', log);
  assert.equal(p.status, 0, log.slice(-900));
  const count = selected.length === 1 ? 12 : 71;
  const matches =
    key === 'n'
      ? log.includes('pass ' + count + '\n')
      : log.includes('Tests  ' + count + ' passed') ||
        log.includes('Tests ' + count + ' passed');
  assert.ok(matches, log.slice(-480));
  trials.push({group, name, round, workers, ms, count});
  writeFileSync(out + 'trials.json', JSON.stringify(trials, null, 2));
  console.log(id, ms.toFixed(1));
}

for (const [group, workers] of [
  ['focus', 1],
  ['serial', 1],
  ['parallel', 4],
]) {
  for (const [round, order] of orders.entries()) {
    for (const key of order) run(key, group, workers, round);
  }
}
