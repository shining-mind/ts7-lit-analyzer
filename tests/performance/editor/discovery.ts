import assert from 'node:assert/strict';
import {realpath, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';
import type {
  DiscoveryCheckpoint,
  DiscoveryConnection,
} from './discovery-counters.js';
import {untilDiagnostic} from './performance.js';

type Sdk = {version: string; packageJsonPath: string; isCurrent(): boolean};
type NativeApi = {
  onLanguageServerInitialized(listener: (sdk: Sdk) => void): vscode.Disposable;
};
type Host = {
  orchestration: {
    idle(): Promise<void>;
    snapshot(): {
      runtimes: {kind: string; openFiles: string[]; stale: boolean}[];
    };
  };
  testing: {connection(): DiscoveryConnection};
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  assert.ok(value, `Missing ${name}`);
  return value;
}

export async function run() {
  const native = vscode.extensions.getExtension(
    'TypeScriptTeam.native-preview'
  );
  const extension = vscode.extensions.getExtension<Host>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(native);
  assert.ok(extension);
  assert.equal(vscode.version, '1.140.0');
  assert.equal(native.packageJSON.version, '1.0.2');
  const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  assert.equal(config.get('analysis.trigger'), 'onType');
  assert.equal(config.get('analysis.debounceMs'), 100);
  const events: Sdk[] = [];
  const api = (await native.activate()) as NativeApi;
  const subscription = api.onLanguageServerInitialized((sdk) =>
    events.push(sdk)
  );

  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert.ok(folder);
  const a = vscode.Uri.joinPath(folder, 'a.ts');
  const b = vscode.Uri.joinPath(folder, 'b.ts');
  const samples: Record<string, number[]> = {};
  const memory: Record<string, {heapUsed: number; rss: number}> = {};
  const work: Record<string, DiscoveryCheckpoint> = {};
  let connection: DiscoveryConnection | undefined;
  function checkpoint(name: string) {
    if (process.env.TS_API_TIMING_DIR) {
      const {heapUsed, rss} = process.memoryUsage();
      memory[name] = {heapUsed, rss};
    }
  }

  async function measure(
    name: string,
    file: vscode.Uri,
    literal: string,
    action: () => Promise<unknown>
  ) {
    const start = file === a ? 16 : 15;
    const {elapsed} = await untilDiagnostic(
      file,
      literal,
      action,
      new vscode.Range(1, start, 1, start + 5)
    );
    samples[name] = [elapsed];
    await extension!.exports.orchestration.idle();
    const {runtimes} = extension!.exports.orchestration.snapshot();
    assert.equal(runtimes.length, 1);
    assert.equal(runtimes[0].kind, 'configured');
    assert.equal(runtimes[0].openFiles.length, name === 'openA' ? 1 : 2);
    assert.equal(runtimes[0].stale, false);
    connection ??= extension!.exports.testing.connection();
    assert.equal(extension!.exports.testing.connection(), connection);

    if (process.env.TS_API_TIMING_DIR) {
      checkpoint(name);
      const observation = connection.discoveryCheckpoint();
      assert.ok(observation.records['x-button'].enriched);
      assert.ok(observation.records['x-input'].enriched);
      assert.equal(observation.records['x-table'].enriched, name !== 'openA');
      work[name] = observation;
    }
  }

  async function open(uri: vscode.Uri) {
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {preview: false});
    return document;
  }

  try {
    let first: vscode.TextDocument | undefined;
    checkpoint('beforeOpen');
    await measure('openA', a, 'bad', async () => {
      first = await open(a);
    });
    const sdk = events.at(-1);
    assert.equal(sdk?.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(requiredEnv('LIT_PERF_SDK'), 'package.json'))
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
    assert.ok(first);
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
      ] as const) {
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
    await extension!.exports.orchestration.idle();
    checkpoint('afterClose');

    await writeFile(
      requiredEnv('LIT_PERF_REPORT'),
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
