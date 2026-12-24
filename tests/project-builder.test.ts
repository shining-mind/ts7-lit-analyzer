import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {test, type OnTestFinishedHandler} from 'vitest';
import {createTestProject, withTemporaryProject} from './project-builder.js';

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

test('standalone Node owns and disposes a temporary project', () => {
  const script = `
    import {existsSync} from 'node:fs';
    import {createTemporaryProject} from './tests/project-builder.ts';
    const project = createTemporaryProject();
    try {
      project.write('src/index.ts', 'export {};');
      if (!existsSync(project.root)) throw Error('missing project');
    } finally {
      project.dispose();
    }
    if (existsSync(project.root)) throw Error('project survived disposal');
  `;
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('standalone lifetime disposes after setup, launch failure and normal exit', async () => {
  for (const phase of ['setup', 'launch', 'exit']) {
    let root = '';
    const operation = withTemporaryProject(async (project) => {
      root = project.root;
      project.write('workspace.code-workspace', '{}');
      assert.equal(existsSync(root), true);
      if (phase !== 'exit') throw new Error(phase);
    });
    if (phase === 'exit') await operation;
    else await assert.rejects(operation, new RegExp(phase));
    assert.equal(existsSync(root), false);
  }
});
