import {spawnSync} from 'node:child_process';
import {cpSync, renameSync, symlinkSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {expect, test} from 'vitest';
import {createTestProject} from '../../project-builder.js';
import {readReport} from './replay.js';

function invoke(script: string, args: string[], input = '') {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx/esm', resolve(import.meta.dirname, script), ...args],
    {encoding: 'utf8', input}
  );
}

test('listing needs no prepared examples and driver import errors remain readable JSON', ({
  onTestFinished,
}) => {
  const {root, write} = createTestProject(onTestFinished);
  write('package.json', '{"type":"module"}');
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  for (const name of [
    'performance',
    'helpers',
    'scenarios',
    'project-builder.ts',
  ]) {
    cpSync(resolve('tests', name), join(root, 'tests', name), {
      recursive: true,
    });
  }
  const program = join(root, 'tests/performance/run.ts');
  const list = invoke(program, ['--list', 'template']);
  expect(list.status, list.stderr + list.stdout).toBe(0);
  expect(readReport(list.stdout).selection.some((item) => item.selected)).toBe(
    true
  );

  const registry = join(root, 'tests/performance/registry.ts');
  renameSync(registry, registry + '.missing');
  const failed = invoke(program, ['template']);
  expect(failed.status).toBe(1);
  expect(readReport(failed.stdout).error).toMatch(/registry/);
});

test('redirected selections and failures produce one JSON document that can be rendered from stdin', () => {
  const listing = invoke('../run.ts', ['--list', 'template']);
  expect(listing.status, listing.stderr).toBe(0);
  expect(
    readReport(listing.stdout)
      .selection.filter((item) => item.selected)
      .map((item) => item.name)
  ).toEqual(['template']);
  const replay = invoke('replay.ts', ['--format', 'markdown'], listing.stdout);
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stdout).toContain('| template |');
  expect(replay.stdout).toContain('Run — Selected by name');
  const failure = invoke('../compare.ts', [
    '--base',
    'HEAD',
    '--head',
    'HEAD',
    'bogus',
  ]);
  expect(failure.status).toBe(1);
  expect(readReport(failure.stdout).error).toMatch(/Unknown scenario/);
});

test('the legacy CLI study requires an explicit standalone selection', () => {
  const name = 'legacy-cli-compare';
  const manual = invoke('../run.ts', ['--list', name]);
  expect(manual.status, manual.stderr).toBe(0);
  expect(readReport(manual.stdout).selection.map((item) => item.name)).toEqual([
    name,
  ]);
  const all = invoke('../run.ts', ['--list', '--all']);
  expect(all.status, all.stderr).toBe(0);
  expect(
    readReport(all.stdout).selection.map((item) => item.name)
  ).not.toContain(name);
  for (const [command, options] of [
    ['../run.ts', ['--all']],
    ['../run.ts', ['cli']],
    ['../compare.ts', []],
  ] as const) {
    const invalid = invoke(command, ['--list', name, ...options]);
    expect(invalid.status).toBe(1);
    expect(readReport(invalid.stdout).error).toMatch(/separately/);
  }
});
