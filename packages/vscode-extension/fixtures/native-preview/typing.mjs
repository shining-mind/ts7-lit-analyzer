import assert from 'node:assert/strict';
import {writeFile, realpath} from 'node:fs/promises';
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
  const uri = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'a.ts'
  );
  let sdk;
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (value) => {
      sdk = value;
    }
  );
  const samples = {cold: [], tag: [], event: [], unchanged: []};
  const work = {};
  const memory = {};
  let doc;
  const line = '  render(){return html`<x-button  .';
  try {
    const {elapsed} = await untilDiagnostic(
      uri,
      'bad',
      async () => {
        doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
      },
      new vscode.Range(3, line.length, 3, line.length + 5)
    );
    samples.cold.push(elapsed);
    assert.equal(sdk.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(process.env.LIT_PERF_SDK, 'package.json'))
    );
    const host = extension.exports;
    async function observe(key) {
      await host.orchestration.idle();
      if (process.env.TS_API_TIMING_DIR) {
        work[key] = host.testing.connection().discoveryCheckpoint();
        memory[key] = process.memoryUsage().rss;
        assert.ok(work[key].records['x-button'].enriched);
      }
    }
    async function query(offset, name, typed, kind) {
      const version = doc.version;
      const items = await vscode.commands.executeCommand(
        'vscode.executeCompletionItemProvider',
        uri,
        doc.positionAt(offset)
      );
      assert.equal(doc.version, version);
      const candidates = items.items.filter(
        (item) => item.label === name && item.kind === kind
      );
      assert.equal(candidates.length, 1, name);
      const item = candidates[0];
      assert.equal(item.insertText, name);
      const range = item.range.replacing ?? item.range;
      assert.ok(range.contains(doc.positionAt(offset)));
      assert.equal(doc.getText(range), typed);
    }
    await query(
      doc.getText().indexOf('.count') - 1,
      'item-count',
      '',
      vscode.CompletionItemKind.Field
    );
    await observe('cold');
    for (const [key, marker, prefix, name] of [
      ['tag', '<x-card-1', '<x-', 'x-card-1'],
      ['event', '@r', '@r', 'ready'],
    ]) {
      const offset = doc.getText().indexOf(marker) + prefix.length;
      assert.ok(offset > prefix.length);
      for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
        const add = i % 2 === 0;
        const tag = key === 'tag';
        const kind = tag
          ? vscode.CompletionItemKind.Class
          : vscode.CompletionItemKind.Event;
        const typed = add ? (tag ? 'x-ccard-1' : 'reeady') : name;
        const change = new vscode.WorkspaceEdit();
        change.replace(
          uri,
          new vscode.Range(
            doc.positionAt(offset),
            doc.positionAt(offset + (add ? 0 : 1))
          ),
          add ? (key === 'tag' ? 'c' : 'e') : ''
        );
        const start = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        await query(offset + Number(add), name, typed, kind);
        samples[key].push(performance.now() - start);
        await observe(key + i);
        const warm = performance.now();
        await query(offset + Number(add), name, typed, kind);
        samples.unchanged.push(performance.now() - warm);
      }
    }
    assert.ok(sdk.isCurrent());
    await writeFile(
      process.env.LIT_PERF_REPORT,
      JSON.stringify({
        pid: process.pid,
        samples,
        work,
        memory,
        vscode: vscode.version,
        nativePreview: native.packageJSON.version,
        sdk: sdk.version,
      })
    );
  } finally {
    subscription.dispose();
    if (doc?.isDirty)
      await vscode.commands.executeCommand('workbench.action.files.revert');
  }
}
