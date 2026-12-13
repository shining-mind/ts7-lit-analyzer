import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import * as cli from '@ts7-lit-analyzer/analyzer-cli';
import {createCommand} from '../dist/command.js';

const binPath = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

function run(...args: string[]) {
  return spawnSync(process.execPath, [binPath, ...args], {
    cwd: tmpdir(),
    encoding: 'utf8',
  });
}

test('has no runtime module exports', () => {
  assert.deepEqual(Object.keys(cli), []);
});

test('infers the option names, format choices and positive color flag', () => {
  const options = createCommand().opts();
  const knownKeys: 'color' | 'project' | 'format' extends keyof typeof options
    ? true
    : false = true;
  const misspelled: 'colour' extends keyof typeof options ? true : false =
    false;
  const format: 'code' | 'list' | 'markdown' = options.format;
  const color: boolean = options.color;
  assert.ok(knownKeys && !misspelled);
  assert.equal(format, 'code');
  assert.equal(color, true);
});

test('passes variadic inputs and parsed options to the root action', async () => {
  let called = false;
  const command = createCommand().action((inputs, options) => {
    called = true;
    assert.deepEqual(inputs, ['src', 'views/*.ts']);
    assert.equal(options.color, false);
    assert.equal(options.format, 'list');
    assert.equal(options.project, 'app');
  });

  await command.parseAsync(
    ['src', '--project', 'app', 'views/*.ts', '--format', 'list', '--no-color'],
    {from: 'user'}
  );
  assert.ok(called);
});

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
