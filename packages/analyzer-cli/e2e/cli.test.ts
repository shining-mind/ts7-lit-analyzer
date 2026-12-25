import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {test} from 'vitest';
import {fileURLToPath} from 'node:url';

const binPath = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

function run(...args: string[]) {
  return spawnSync(process.execPath, [binPath, ...args], {
    cwd: tmpdir(),
    encoding: 'utf8',
  });
}

test('bin prints the package version and exits successfully', () => {
  const result = run('--version');
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, 'ts7-lit-analyzer 0.0.0\n');
});

test('help needs no project and exposes dash-case options', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /--no-color/);
  assert.match(result.stdout, /--show-incomplete/);
  assert.doesNotMatch(result.stdout, /--noColor/);
  assert.match(result.stdout, /Exit codes/);
});

test('usage failures have a single message and exit 2', () => {
  for (const args of [
    ['--noColor'],
    ['--unknown'],
    ['--format', 'json'],
    ['--project'],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.match(/error:/g)?.length, 1);
    assert.ok(result.stderr.includes(args[0]!));
  }
});
