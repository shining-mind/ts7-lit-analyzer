import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const repository = resolve(import.meta.dirname, '../../..');
const cli = join(repository, 'packages/analyzer-cli/dist/bin.js');
export const counterFile = 'apps/catalog/src/counter.ts';
export const consumers = ['src/a.ts', 'src/b.ts'];

export const expectedProblems = {
  number: [
    `src/a.ts:6:18–6:23  error  Type '"bad"' is not assignable to 'number'.  (no-incompatible-type-binding)`,
    `src/b.ts:2:18–2:23  error  Type '"two"' is not assignable to 'number'.  (no-incompatible-type-binding)`,
  ],
  string: [
    "src/a.ts:5:18–5:23  error  Type 'number' is not assignable to 'string'.  (no-incompatible-type-binding)",
  ],
};

export function prepareCatalog(directory: string) {
  execFileSync(
    process.execPath,
    [
      join(repository, 'tests/fixtures/editor-acceptance.mjs'),
      directory,
      '--profile',
      'small',
    ],
    {encoding: 'utf8'}
  );
}

export function counterReplacements(original: string) {
  assert.equal(original.split('count = 0;').length, 2);
  return ["'one'", "'two'", "''"].map((value) =>
    original.replace('count = 0;', 'count = ' + value + ';')
  );
}

/** Replace the closed contributor without writing either consumer. */
export function replaceCounter(workspace: string) {
  const file = join(workspace, counterFile);
  for (const text of counterReplacements(readFileSync(file, 'utf8'))) {
    const next = file + '.next';
    writeFileSync(next, text, {flag: 'wx'});
    renameSync(next, file);
  }
}

export function checkCatalog(
  workspace: string,
  type: keyof typeof expectedProblems
) {
  const cwd = join(workspace, 'apps/catalog');
  const args = [cli, '--format', 'list', '--no-color', ...consumers];
  const start = performance.now();
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout: 30000,
  });
  const elapsed = performance.now() - start;

  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  const problems = expectedProblems[type];
  const summary = problems.length === 1 ? '1 error' : '2 errors';
  const lines = result.stdout.trimEnd().split(/\r?\n/);
  assert.deepEqual(lines, [...problems, '', `Checked 2 files. ${summary}.`]);
  return {elapsed, problems: lines.slice(0, -2)};
}
