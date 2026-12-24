import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import * as vscode from 'vscode';
import {
  findings,
  open,
  until,
} from '../../packages/vscode-extension/e2e/providers.js';
import {problemLine} from './problem-line.js';
import type {TestHost} from '../../packages/vscode-extension/test/helpers/host-api.js';

const workspace = process.env.REFERENCE_WORKSPACE;
const apps = ['catalog', 'offers', 'playground'];

function fresh(app: string) {
  assert.ok(workspace);
  assert.ok(process.env.REFERENCE_NODE);
  const cli = join(
    import.meta.dirname,
    '../../packages/analyzer-cli/dist/bin.js'
  );
  const result = spawnSync(
    process.env.REFERENCE_NODE,
    [cli, '--format', 'list', '--no-color', 'src/main.ts'],
    {cwd: join(workspace, 'apps', app), encoding: 'utf8'}
  );
  assert.ifError(result.error);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return result.stdout
    .split(/\r?\n/)
    .filter((line) => /  (error|warning)  /.test(line));
}

export async function run() {
  assert.ok(workspace);
  const extension = vscode.extensions.getExtension<TestHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const host = await extension.activate();
  const docs: vscode.TextDocument[] = [];
  for (const app of apps) docs.push(await open('apps/' + app + '/src/main.ts'));
  const report = () =>
    docs.map((doc) => findings(doc).map((item) => problemLine(doc, item)));
  await host.orchestration.idle();
  const initial = apps.map(fresh);
  assert.deepEqual(
    initial.map((items) => items.length),
    [1, 0, 1]
  );
  await until(
    'saved initial shop diagnostics',
    () => JSON.stringify(report()) === JSON.stringify(initial)
  );
  await host.orchestration.idle();
  const coordinator = host.testing.coordinator();
  const runtimes = docs.map((doc) => {
    const key = coordinator.associations.get(doc.uri.toString(true));
    assert.ok(key);
    const runtime = coordinator.runtimes.get(key);
    assert.ok(runtime);
    return runtime;
  });
  const watches = coordinator.server.watches;
  assert.ok(watches);
  assert.equal(new Set(runtimes).size, 3);
  const file = join(workspace, 'packages/components/src/product-card.ts');
  const source = await readFile(file, 'utf8');
  const writeCard = async (text: string) => {
    await vscode.workspace.fs.writeFile(
      vscode.Uri.file(file),
      Buffer.from(text)
    );
    watches['send'](file, false, dirname(file));
    watches['send'](file, false);
  };
  // Establish the closed file before measuring the edit, as in the counter replay.
  // Some watchers report first observation as a workspace-wide creation.
  const consumers = runtimes.slice(0, 2);
  const baselines = consumers.map((runtime) => runtime.acceptedRevision);
  await writeCard(source + '\n');
  await until('established card observation', () =>
    consumers.every(
      (runtime, i) => runtime.acceptedRevision > baselines[i] && !runtime.stale
    )
  );
  await host.orchestration.idle();
  assert.deepEqual(report(), initial);
  const control = runtimes[2];
  const revision = control.revision;
  const versions = docs.map((doc) => doc.version);
  const changed = source.replace('GenericCard<Product>', 'GenericCard<string>');
  assert.notEqual(changed, source);
  const checks: string[] = [];
  const logger = host.testing.logger;
  const debug = logger.debug;
  logger.debug = function (event, fields) {
    if (event === 'work.analysis' && Array.isArray(fields?.checked)) {
      checks.push(
        ...fields.checked.filter(
          (value): value is string => typeof value === 'string'
        )
      );
    }
    return debug.call(this, event, fields);
  };
  try {
    const previous = consumers.map((runtime) => runtime.acceptedRevision);
    await writeCard(changed);
    // Let both editor projects publish before the synchronous CLI processes
    // occupy the extension host's event loop.
    await until('both consumers accepted the card edit', () =>
      consumers.every(
        (runtime, i) => runtime.acceptedRevision > previous[i] && !runtime.stale
      )
    );
    await host.orchestration.idle();
    const expected = apps.map(fresh);
    assert.deepEqual(
      expected.map((items) => items.length),
      [2, 1, 1]
    );
    assert.deepEqual(expected[2], initial[2]);
    await until(
      'saved shared card diagnostics',
      () => JSON.stringify(report()) === JSON.stringify(expected)
    );
    await host.orchestration.idle();
    assert.deepEqual(
      docs.map((doc) => doc.version),
      versions
    );
    assert.equal(control.revision, revision);
    assert.ok(!checks.includes(docs[2].fileName));
    for (const doc of docs.slice(0, 2))
      assert.ok(checks.includes(doc.fileName));
    console.log(
      'Verified both shared card consumers against the CLI and unchanged Playground'
    );
  } catch (error) {
    console.log('Shop findings', JSON.stringify(report()), checks);
    console.log(
      'Shop host state',
      JSON.stringify(host.orchestration.snapshot())
    );
    throw error;
  } finally {
    logger.debug = debug;
  }
}
