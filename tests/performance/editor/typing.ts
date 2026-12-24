import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile, writeFile, realpath} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import * as vscode from 'vscode';
import {waitForWorkspaceWatcher} from '../../editor/workspace-watcher.js';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import {
  completionLabel,
  until,
} from '../../../packages/vscode-extension/e2e/providers.js';
import {
  untilDiagnostic,
  traceProviders,
  type ProviderLogger,
} from './performance.js';

type TestingHost = {
  orchestration: {
    idle(): Promise<void>;
    snapshot(): {runtimes: {acceptedRevision: number}[]};
  };
  testing: {
    logger: ProviderLogger;
    connection(): {
      discoveryCheckpoint(): {records: Record<string, {enriched: boolean}>};
      pendingSnapshotCount(): number;
    };
    coordinator(): {
      host: {output: {continuation: {show: () => void; ready: unknown}}};
    };
  };
};

export async function run() {
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  const extension = vscode.extensions.getExtension<TestingHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(native);
  assert.ok(extension);
  assert.ok(vscode.workspace.workspaceFolders?.[0]);
  const uri = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'a.ts'
  );
  let sdk: TypeScriptSDK | undefined;
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (value) => {
      sdk = value;
    }
  );
  const samples: Record<string, number[]> = {
    cold: [],
    firstCompletion: [],
    tag: [],
    event: [],
    property: [],
    attribute: [],
    toggle: [],
    method: [],
    inferred: [],
    api: [],
    incomplete: [],
    unchanged: [],
    rapid: [],
    keypress: [],
    deletion: [],
    bindingKey: [],
    bindingDeletion: [],
    newReceiver: [],
    automatic: [],
  };
  const work: Record<string, unknown> = {};
  const memory: Record<string, number> = {};
  let doc: vscode.TextDocument | undefined;
  const line = '  render(){return html`<x-button  .';
  try {
    const opening = performance.now();
    const {elapsed} = await untilDiagnostic(
      uri,
      'bad',
      async () => {
        doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
      },
      new vscode.Range(5, line.length, 5, line.length + 5)
    );
    samples.cold.push(elapsed);
    assert.ok(sdk);
    assert.ok(doc);
    const document = doc;
    assert.ok(process.env.LIT_PERF_SDK);
    assert.ok(process.env.LIT_PERF_REPORT);
    assert.equal(sdk.version, '7.1.0-beta');
    assert.ok(sdk.packageJsonPath);
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(process.env.LIT_PERF_SDK, 'package.json'))
    );
    const host = extension.exports;
    const trace = process.env.TS_API_TIMING_DIR
      ? traceProviders(host.testing.logger)
      : undefined;
    async function observe(key: string) {
      await host.orchestration.idle();
      if (process.env.TS_API_TIMING_DIR) {
        const checkpoint = host.testing.connection().discoveryCheckpoint();
        work[key] = checkpoint;
        memory[key] = process.memoryUsage().rss;
        assert.ok(checkpoint.records['x-button'].enriched);
      }
    }
    async function query(
      operation: string,
      offset: number,
      name: string,
      typed: string,
      kind: vscode.CompletionItemKind
    ) {
      const finish = trace?.begin(operation, 'completion', document, offset);
      const version = document.version;
      const items = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        uri,
        document.positionAt(offset)
      );
      assert.equal(document.version, version);
      assert.ok(items);
      const candidates = items.items.filter(
        (item) => completionLabel(item) === name && item.kind === kind
      );
      assert.equal(candidates.length, 1, name);
      const item = candidates[0];
      assert.equal(item.insertText, name);
      assert.ok(item.range);
      const range =
        'replacing' in item.range ? item.range.replacing : item.range;
      assert.ok(range.contains(document.positionAt(offset)));
      assert.equal(document.getText(range), typed);
      finish?.();
    }
    await query(
      'firstCompletion',
      document.getText().indexOf('.count') - 1,
      'item-count',
      '',
      vscode.CompletionItemKind.Field
    );
    samples.firstCompletion.push(performance.now() - opening);
    await observe('cold');
    const kinds = vscode.CompletionItemKind;
    for (const [key, marker, prefix, name, kind, inserted, edited] of [
      ['tag', '<x-card-1', '<x-', 'x-card-1', kinds.Class, 'c', 'x-ccard-1'],
      ['event', '@r', '@r', 'ready', kinds.Event, 'e', 'reeady'],
      ['property', '.count', '.co', 'count', kinds.Property, 'u', 'couunt'],
      [
        'attribute',
        'item-count',
        'item-',
        'item-count',
        kinds.Field,
        'c',
        'item-ccount',
      ],
      ['toggle', '?active', '?ac', 'active', kinds.Field, 't', 'acttive'],
    ] as const) {
      const offset = document.getText().indexOf(marker) + prefix.length;
      assert.ok(offset > prefix.length);
      for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
        const add = i % 2 === 0;
        const typed = add ? edited : name;
        const change = new vscode.WorkspaceEdit();
        change.replace(
          uri,
          new vscode.Range(
            document.positionAt(offset),
            document.positionAt(offset + (add ? 0 : 1))
          ),
          add ? inserted : ''
        );
        const start = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        await query(key, offset + Number(add), name, typed, kind);
        samples[key].push(performance.now() - start);
        await observe(key + i);
        const invalid = vscode.languages
          .getDiagnostics(uri)
          .some(
            (d) =>
              d.source === 'ts7-lit-analyzer' &&
              d.code === 'no-incompatible-type-binding' &&
              document.getText(d.range) === 'count'
          );
        assert.equal(
          invalid,
          key !== 'property' || !add,
          key + ' current Problems'
        );
        const warm = performance.now();
        await query('unchanged', offset + Number(add), name, typed, kind);
        samples.unchanged.push(performance.now() - warm);
      }
    }
    // Ask for a real binding immediately after a TypeScript edit. Edits
    // before and after the template include an actual change of binding type.
    for (const [key, original, changed] of [
      ['method', 'if (this.expanded)', 'if (!this.expanded)'],
      ['inferred', 'if (this.caption)', 'if (!this.caption)'],
      ['api', 'expanded = false;', 'expanded = 1;'],
      ['incomplete', 'this.reset();', 'this.'],
    ] as const) {
      for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
        const edit = i % 2 === 0;
        const before = edit ? original : changed;
        const after = edit ? changed : original;
        const offset = document.getText().lastIndexOf(before);
        assert.ok(offset > 0, key);
        const change = new vscode.WorkspaceEdit();
        change.replace(
          uri,
          new vscode.Range(
            document.positionAt(offset),
            document.positionAt(offset + before.length)
          ),
          after
        );
        const start = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        const ready = document.getText().indexOf('@ready') + 2;
        assert.ok(ready > 1);
        await query(key, ready, 'ready', 'ready', kinds.Event);
        samples[key].push(performance.now() - start);
        await observe(key + i);
        const errors = vscode.languages
          .getDiagnostics(uri)
          .filter(
            (d) =>
              d.source === 'ts7-lit-analyzer' &&
              d.code === 'no-incompatible-type-binding'
          )
          .map((d) => document.getText(d.range))
          .sort();
        assert.deepEqual(
          errors,
          key === 'api' && edit ? ['count', 'expanded'] : ['count'],
          key
        );
      }
    }
    // Send the next edit immediately after the answer. Checking Problems
    // between keys would hide a full refresh on a superseded rule pass.
    const event = document.getText().indexOf('@ready') + 2;
    assert.ok(event > 1);
    for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
      const insert = i % 2 === 0;
      const change = new vscode.WorkspaceEdit();
      change.replace(
        uri,
        new vscode.Range(
          document.positionAt(event),
          document.positionAt(event + (insert ? 0 : 1))
        ),
        insert ? 'e' : ''
      );
      const start = performance.now();
      assert.ok(await vscode.workspace.applyEdit(change));
      await query(
        'rapid',
        event + Number(insert),
        'ready',
        insert ? 'reeady' : 'ready',
        kinds.Event
      );
      samples.rapid.push(performance.now() - start);
    }
    await observe('rapid');
    assert.ok(
      vscode.languages
        .getDiagnostics(uri)
        .some(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            d.code === 'no-incompatible-type-binding' &&
            document.getText(d.range) === 'count'
        )
    );
    const index = document.getText().indexOf('.expanded=') + 1;
    assert.ok(index > 0);
    // Schedule against the start of the burst so applyEdit and timer delays
    // do not accumulate. The 33-key burst spans 800 ms, crossing one 500 ms
    // maximum wait with room for jitter before the second one.
    async function erase(
      start: number,
      count: number,
      key: 'keypress' | 'bindingKey'
    ) {
      const checkpoints: {elapsedMs: number; snapshots: number}[] = [];
      const burstStart = performance.now();
      let submitted = burstStart;
      for (let i = 0; i < count; i++) {
        const wait = burstStart + i * 25 - performance.now();
        if (wait > 0) await delay(wait);
        const end = start + count - i;
        const change = new vscode.WorkspaceEdit();
        change.delete(
          uri,
          new vscode.Range(
            document.positionAt(end - 1),
            document.positionAt(end)
          )
        );
        submitted = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        samples[key].push(performance.now() - submitted);
        if (trace)
          checkpoints.push({
            elapsedMs: performance.now() - burstStart,
            snapshots: host.testing.connection().pendingSnapshotCount(),
          });
      }
      if (trace)
        work[key === 'keypress' ? 'deletionKeys' : 'bindingDeletionKeys'] =
          checkpoints;
      return submitted;
    }
    let last = await erase(index + 1, 'expanded'.length - 1, 'keypress');
    await query('deletion', index + 1, 'expanded', 'e', kinds.Property);
    samples.deletion.push(performance.now() - last);
    await observe('deletion');
    assert.ok(
      vscode.languages
        .getDiagnostics(uri)
        .some(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            d.code === 'no-incompatible-type-binding' &&
            document.getText(d.range) === 'count'
        )
    );
    const binding = '.e=${this.expandedUntilDismissed}';
    const begin = document.getText().indexOf(binding);
    assert.ok(begin >= 0);
    last = await erase(begin, binding.length, 'bindingKey');
    if (process.env.TS_API_TIMING_DIR) {
      work.beforeFinalRequest = host.testing
        .connection()
        .pendingSnapshotCount();
    }
    await query('bindingDeletion', begin, 'expanded', '', kinds.Field);
    samples.bindingDeletion.push(performance.now() - last);
    await observe('bindingDeletion');
    assert.ok(
      vscode.languages
        .getDiagnostics(uri)
        .some(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            d.code === 'no-incompatible-type-binding' &&
            document.getText(d.range) === 'count'
        )
    );

    // A real tag, absent from the previous markup, can require one new
    // declaration. Its first use must not scan every export or framework file.
    const tag = document.getText().indexOf('<x-card-1>') + '<x-card-1'.length;
    assert.ok(tag > '<x-card-1'.length);
    const insert = new vscode.WorkspaceEdit();
    insert.insert(uri, document.positionAt(tag), '0 .co');
    last = performance.now();
    assert.ok(await vscode.workspace.applyEdit(insert));
    await query('newReceiver', tag + 5, 'count', 'co', kinds.Property);
    samples.newReceiver.push(performance.now() - last);
    await observe('newReceiver');

    // Keep the extension's delay, admission, completion and provider handoff
    // in the sample. Replace only the UI command in an unfocused test host.
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor);
    assert.equal(editor.document, document);
    const continuation = host.testing.coordinator().host.output.continuation;
    const show = continuation.show;
    const initial = document.getText();
    const insertion = tag + 5;
    const at = document.positionAt(insertion);
    try {
      for (const [keys, typed, name, kind] of [
        [' it', 'it', 'item-count', kinds.Field],
        [' ?ac', 'ac', 'active', kinds.Field],
        [' @re', 're', 'ready', kinds.Event],
        [' .ac', 'ac', 'active', kinds.Property],
      ] as const) {
        const opened = Promise.withResolvers<void>();
        const finalVersion = document.version + keys.length;
        const shown: number[] = [];
        continuation.show = () => {
          shown.push(document.version);
          if (document.version === finalVersion) opened.resolve();
        };
        editor.selection = new vscode.Selection(at, at);
        await delay(50);
        let cursor = insertion;
        let started = 0;
        for (const letter of keys) {
          started = performance.now();
          assert.ok(
            await editor.edit((edit) =>
              edit.insert(document.positionAt(cursor), letter)
            )
          );
          const next = document.positionAt(++cursor);
          editor.selection = new vscode.Selection(next, next);
        }
        await Promise.race([opened.promise, delay(2500)]);
        assert.equal(document.version, finalVersion);
        assert.equal(
          shown.filter((version) => version === finalVersion).length,
          1,
          'missing automatic ' + keys
        );
        assert.equal(
          new Set(shown).size,
          shown.length,
          'duplicate automatic list'
        );
        assert.ok(continuation.ready);
        await query('automatic', cursor, name, typed, kind);
        samples.automatic.push(performance.now() - started);
        assert.ok(!continuation.ready);
        await host.orchestration.idle();
        assert.ok(
          await editor.edit((edit) =>
            edit.delete(new vscode.Range(at, document.positionAt(cursor)))
          )
        );
        await host.orchestration.idle();
        assert.equal(document.getText(), initial);
      }
    } finally {
      continuation.show = show;
    }
    await observe('automatic');

    // Changing only installed JS must revoke the current attribute mapping.
    await waitForWorkspaceWatcher();
    const file = join(
      dirname(document.fileName),
      'node_modules',
      'typing-elements',
      'Button.js'
    );
    const implementation = await readFile(file, 'utf8');
    const position = document.positionAt(
      document.getText().indexOf('.count') - 1
    );
    const before = host.orchestration.snapshot().runtimes[0].acceptedRevision;
    await writeFile(file, implementation.replace('item-count', 'new-count'));
    await until('edited dependency', async () => {
      await host.orchestration.idle();
      return (
        host.orchestration.snapshot().runtimes[0]?.acceptedRevision > before
      );
    });
    const updated = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      position
    );
    assert.ok(updated);
    assert.deepEqual(
      updated.items
        .filter(
          (item) =>
            typeof item.label === 'string' &&
            ['item-count', 'new-count'].includes(item.label)
        )
        .map((item) => item.label),
      ['new-count']
    );
    assert.ok(sdk.isCurrent());
    await writeFile(
      process.env.LIT_PERF_REPORT,
      JSON.stringify({
        pid: process.pid,
        samples,
        providers: trace?.points,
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
