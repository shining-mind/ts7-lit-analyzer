import assert from 'node:assert/strict';
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import test from 'node:test';
import {createRequire} from 'node:module';
import {connectToServer} from '../../packages/analyzer-core/dist/server/connection.js';
import {selectFiles} from '../../packages/analyzer-cli/dist/selection.js';
import {
  analyze,
  consumers,
  prepareWorkspace,
  sizes,
  traceRules,
  verify,
  verifyTrace,
} from './batch-fixture.mjs';
import {largeProject} from './large.mjs';

test('large CLI selection excludes the dashboard and spans shared and distinct tags', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'lit-batch-selection-'));
  t.after(() => rm(parent, {recursive: true, force: true}));
  const cwd = join(parent, 'project');
  prepareWorkspace(cwd, 'cli');
  const registry = {validateProjectSourceFile: async () => true};
  for (const size of sizes.cli) {
    const inputs = consumers('cli').slice(0, size);
    const names = inputs.map(({name}) => name);
    const selected = await selectFiles(cwd, names.toReversed(), registry);
    assert.deepEqual(
      selected.map((file) => basename(file)),
      names
    );
    for (const [i, {text}] of inputs.entries()) {
      assert.ok(text.includes('<perf-card-0 '));
      assert.ok(text.includes('<perf-card-' + (i + 1) + ' '));
    }
  }
});

test('rule entry captures actual lazy generations and editor retries independent of RPC', async (t) => {
  const inputs = consumers('editor');
  const files = inputs.map(({name}) => '/virtual/' + name);
  // A fixture install can resolve a separate copy of the same SDK.
  const core = createRequire(
    new URL('../../packages/analyzer-core/package.json', import.meta.url)
  );
  const {API} = await import(core.resolve('typescript/async'));
  const {createFileSystemLayer} = await import(core.resolve('typescript/fs'));
  // The server compares its program configuration with the saved profile.
  const root = await realpath(
    await mkdtemp(join(tmpdir(), 'lit-batch-config-'))
  );
  t.after(() => rm(root, {recursive: true, force: true}));
  const config = join(root, 'tsconfig.json');
  const text = JSON.stringify({files});
  await writeFile(config, text);
  const fileSystem = createFileSystemLayer([
    [config, text],
    ...inputs.map(({text}, i) => [files[i], text]),
    ...largeProject()
      .options.files.slice(0, inputs.length)
      .map(({fileName, text}) => ['/virtual/' + basename(fileName), text]),
    [
      '/virtual/node_modules/lit/index.d.ts',
      "export class LitElement extends HTMLElement {} export {html} from 'lit-html';",
    ],
    [
      '/virtual/node_modules/lit-html/package.json',
      '{"name":"lit-html","version":"3.0.0","types":"index.d.ts"}',
    ],
    [
      '/virtual/node_modules/lit-html/index.d.ts',
      'export declare function html(strings: TemplateStringsArray,...values:unknown[]): unknown;',
    ],
  ]);
  const api = new API({cwd: '/', runExternalCode: false});
  t.mock.method(api, 'getCurrentLanguageServerSnapshot', () =>
    api.createSnapshot({
      fileSystem,
      openProjects: [config],
      openFiles: files,
      ensurePrograms: true,
    })
  );
  t.mock.method(API, 'fromLSPConnection', async () => api);
  const connection = await connectToServer('test-pipe');
  t.after(() => connection.dispose());
  const association = await connection.defaultProject(files[0]);
  const {templates: session, current} = await connection.openProject(
    association,
    files
  );
  const trace = traceRules(session);
  const results = await analyze(session, files, 'sequential', current);
  verify(results, inputs, current(), true);
  verifyTrace(trace, inputs, current().generation, true);
  assert.throws(() => verify(results.toReversed(), inputs, current(), true));
  assert.throws(() =>
    verifyTrace(trace.slice(1), inputs, current().generation, true)
  );
  trace.length = 0;
  const repeated = await analyze(session, files, 'sequential');
  verifyTrace(trace, inputs, current().generation, false);
  assert.deepEqual(
    repeated.map((r) => r.diagnostics),
    results.map((r) => r.diagnostics)
  );
  const changed = structuredClone(inputs);
  changed[0].text = changed[0].text.replace('bad', 'new');
  assert.throws(() => verify(results, changed, current(), true));
});
