import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';
import {untilDiagnostic} from './performance.mjs';

export async function run() {
  const native = vscode.extensions.getExtension(
    'TypeScriptTeam.native-preview'
  );
  const extension = vscode.extensions.getExtension(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  assert.equal(config.get('analysis.trigger'), 'onType');
  assert.equal(config.get('analysis.debounceMs'), 100);
  const events = [];
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (sdk) => events.push(sdk)
  );

  const folder = vscode.workspace.workspaceFolders[0].uri;
  const a = vscode.Uri.joinPath(folder, 'a.ts');
  const b = vscode.Uri.joinPath(folder, 'b.ts');
  const samples = {};
  const memory = {};
  const work = {};
  let connection;
  function checkpoint(name) {
    if (process.env.TS_API_TIMING_DIR) {
      const {heapUsed, rss} = process.memoryUsage();
      memory[name] = {heapUsed, rss};
    }
  }

  async function measure(name, file, literal, action) {
    const start = file === a ? 16 : 15;
    const {elapsed} = await untilDiagnostic(
      file,
      literal,
      action,
      new vscode.Range(1, start, 1, start + 5)
    );
    samples[name] = [elapsed];
    const host = extension.exports;
    await host.orchestration.idle();
    const {runtimes} = host.orchestration.snapshot();
    assert.equal(runtimes.length, 1);
    assert.equal(runtimes[0].kind, 'configured');
    assert.equal(runtimes[0].openFiles.length, name === 'openA' ? 1 : 2);
    assert.equal(runtimes[0].stale, false);
    connection ??= host.testing.connection();
    assert.equal(host.testing.connection(), connection);

    if (process.env.TS_API_TIMING_DIR) {
      checkpoint(name);
      const observation = connection.discoveryCheckpoint();
      assert.ok(observation.records['x-button'].enriched);
      assert.ok(observation.records['x-input'].enriched);
      assert.equal(observation.records['x-table'].enriched, name !== 'openA');
      work[name] = observation;
    }
  }

  async function open(uri) {
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {preview: false});
    return document;
  }

  try {
    let first;
    checkpoint('beforeOpen');
    await measure('openA', a, 'bad', async () => {
      first = await open(a);
    });
    const sdk = events.at(-1);
    assert.equal(sdk?.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(process.env.LIT_PERF_SDK, 'package.json'))
    );

    await measure('openB', b, 'two', () => open(b));
    const siblingDiagnostics = () =>
      vscode.languages
        .getDiagnostics(b)
        .filter((d) => d.source === 'ts7-lit-analyzer')
        .map(({message, range, code, severity}) => ({
          message,
          range,
          code,
          severity,
        }));
    const original = siblingDiagnostics();
    assert.equal(original.length, 1);
    assert.ok(original[0].range.isEqual(new vscode.Range(1, 15, 1, 20)));
    assert.equal(
      original[0].message,
      `Type '"two"' is not assignable to 'number'.`
    );
    const offset = first.getText().indexOf("'bad'");
    assert.ok(offset >= 0);
    const change = new vscode.WorkspaceEdit();
    change.replace(
      a,
      new vscode.Range(first.positionAt(offset), first.positionAt(offset + 5)),
      "'new'"
    );
    await measure('editA', a, 'new', async () => {
      assert.ok(await vscode.workspace.applyEdit(change));
    });
    assert.deepEqual(siblingDiagnostics(), original);
    if (process.env.TS_API_TIMING_DIR) {
      const current = work.editA;
      assert.deepEqual(current.checkedFiles, ['a.ts']);
      assert.equal(current.localUpdates, 1);
      assert.equal(current.metadataChecks, 2);
      for (const key of [
        'resolutionChecks',
        'indexPasses',
        'frameworkScans',
        'provenanceScans',
        'classCollections',
        'retainedQueries',
      ]) {
        assert.equal(current[key], 0, key);
      }
      assert.equal(current.reusedRecords, 3);
      assert.ok(current.projectEdges > 0);
      assert.equal(current.reusedProjectEdges, current.projectEdges);
    }
    assert.ok(first.isDirty);
    assert.equal(events.at(-1), sdk);
    assert.ok(sdk.isCurrent());

    await vscode.window.showTextDocument(first);
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor'
    );
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await extension.exports.orchestration.idle();
    checkpoint('afterClose');

    await writeFile(
      process.env.LIT_PERF_REPORT,
      JSON.stringify({
        pid: process.pid,
        samples,
        memory,
        work,
        vscode: vscode.version,
        nativePreview: native.packageJSON.version,
        sdk: sdk.version,
      })
    );
  } finally {
    subscription.dispose();
  }
}
