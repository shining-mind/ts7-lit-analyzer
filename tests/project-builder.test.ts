import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {test, type OnTestFinishedHandler} from 'vitest';
import {createTestProject} from './project-builder.js';

test('isolated projects retain malformed inputs and clean up independently', (t) => {
  const first = createTestProject(t.onTestFinished);
  const second = createTestProject(t.onTestFinished);
  assert.notEqual(first.root, second.root);
  first.write('tsconfig.json', '{"compilerOptions": {');
  first.write('custom-elements.json', '{broken');
  second.write('tsconfig.json', '{"compilerOptions":{"noEmit":true}}');
  second.write('custom-elements.json', '{"modules":[]}');
  second.write(
    'registrations.ts',
    `
    class First extends HTMLElement {first = 1}
    class Second extends HTMLElement {second = 2}
    interface HTMLElementTagNameMap {'x-conflict': First}
    interface HTMLElementTagNameMap {'x-conflict': Second}
  `
  );
  assert.throws(() =>
    JSON.parse(readFileSync(join(first.root, 'custom-elements.json'), 'utf8'))
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(second.root, 'custom-elements.json'), 'utf8')),
    {modules: []}
  );
  const tsc = join(process.cwd(), 'node_modules/typescript/bin/tsc');
  const invalid = spawnSync(process.execPath, [tsc, '--noEmit'], {
    cwd: first.root,
    encoding: 'utf8',
  });
  assert.ifError(invalid.error);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stdout, /error TS1005/);
  const ambiguous = spawnSync(process.execPath, [tsc, '--noEmit'], {
    cwd: second.root,
    encoding: 'utf8',
  });
  assert.ifError(ambiguous.error);
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stdout, /error TS2717/);
});

test('project writes reject paths and links that escape the root', (t) => {
  const project = createTestProject(t.onTestFinished);
  const other = createTestProject(t.onTestFinished);
  symlinkSync(other.root, join(project.root, 'link'), 'dir');
  for (const path of [
    '../outside.ts',
    join(other.root, 'outside.ts'),
    'link/outside.ts',
  ]) {
    assert.throws(() => project.write(path, 'escape'));
  }
  assert.equal(existsSync(join(other.root, 'outside.ts')), false);
});

test('registered cleanup removes the project even after a failed write', async (t) => {
  let cleanup: OnTestFinishedHandler | undefined;
  const project = createTestProject((callback) => {
    cleanup = callback;
  });
  project.write('src/index.ts', 'export {};');
  assert.throws(() => project.write('../escape', ''));
  assert.ok(cleanup);
  await cleanup(t);
  assert.equal(existsSync(project.root), false);
});
