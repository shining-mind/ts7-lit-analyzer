import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {readFile, writeFile, realpath} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import * as vscode from 'vscode';
import {completionLabel, until} from './providers.mjs';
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
  const samples = {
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
  const work = {};
  const memory = {};
  let doc;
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
        (item) => completionLabel(item) === name && item.kind === kind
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
    ]) {
      const offset = doc.getText().indexOf(marker) + prefix.length;
      assert.ok(offset > prefix.length);
      for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
        const add = i % 2 === 0;
        const typed = add ? edited : name;
        const change = new vscode.WorkspaceEdit();
        change.replace(
          uri,
          new vscode.Range(
            doc.positionAt(offset),
            doc.positionAt(offset + (add ? 0 : 1))
          ),
          add ? inserted : ''
        );
        const start = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        await query(offset + Number(add), name, typed, kind);
        samples[key].push(performance.now() - start);
        await observe(key + i);
        const invalid = vscode.languages
          .getDiagnostics(uri)
          .some(
            (d) =>
              d.source === 'ts7-lit-analyzer' &&
              d.code === 'no-incompatible-type-binding' &&
              doc.getText(d.range) === 'count'
          );
        assert.equal(
          invalid,
          key !== 'property' || !add,
          key + ' current Problems'
        );
        const warm = performance.now();
        await query(offset + Number(add), name, typed, kind);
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
    ]) {
      for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
        const edit = i % 2 === 0;
        const before = edit ? original : changed;
        const after = edit ? changed : original;
        const offset = doc.getText().lastIndexOf(before);
        assert.ok(offset > 0, key);
        const change = new vscode.WorkspaceEdit();
        change.replace(
          uri,
          new vscode.Range(
            doc.positionAt(offset),
            doc.positionAt(offset + before.length)
          ),
          after
        );
        const start = performance.now();
        assert.ok(await vscode.workspace.applyEdit(change));
        const ready = doc.getText().indexOf('@ready') + 2;
        assert.ok(ready > 1);
        await query(ready, 'ready', 'ready', kinds.Event);
        samples[key].push(performance.now() - start);
        await observe(key + i);
        const errors = vscode.languages
          .getDiagnostics(uri)
          .filter(
            (d) =>
              d.source === 'ts7-lit-analyzer' &&
              d.code === 'no-incompatible-type-binding'
          )
          .map((d) => doc.getText(d.range))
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
    const event = doc.getText().indexOf('@ready') + 2;
    assert.ok(event > 1);
    for (let i = 0; i < Number(process.env.LIT_PERF_REPEATS); i++) {
      const insert = i % 2 === 0;
      const change = new vscode.WorkspaceEdit();
      change.replace(
        uri,
        new vscode.Range(
          doc.positionAt(event),
          doc.positionAt(event + (insert ? 0 : 1))
        ),
        insert ? 'e' : ''
      );
      const start = performance.now();
      assert.ok(await vscode.workspace.applyEdit(change));
      await query(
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
            doc.getText(d.range) === 'count'
        )
    );
    const index = doc.getText().indexOf('.expanded=') + 1;
    assert.ok(index > 0);
    let last = 0;
    for (let remaining = 'expanded'.length; remaining > 1; remaining--) {
      const change = new vscode.WorkspaceEdit();
      change.delete(
        uri,
        new vscode.Range(
          doc.positionAt(index + remaining - 1),
          doc.positionAt(index + remaining)
        )
      );
      last = performance.now();
      assert.ok(await vscode.workspace.applyEdit(change));
      samples.keypress.push(performance.now() - last);
      if (remaining > 2) await delay(25);
    }
    await query(index + 1, 'expanded', 'e', kinds.Property);
    samples.deletion.push(performance.now() - last);
    await observe('deletion');
    assert.ok(
      vscode.languages
        .getDiagnostics(uri)
        .some(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            d.code === 'no-incompatible-type-binding' &&
            doc.getText(d.range) === 'count'
        )
    );
    const binding = '.e=${this.expandedUntilDismissed}';
    const begin = doc.getText().indexOf(binding);
    assert.ok(begin >= 0);
    for (let n = binding.length; n > 0; n--) {
      const change = new vscode.WorkspaceEdit();
      change.delete(
        uri,
        new vscode.Range(
          doc.positionAt(begin + n - 1),
          doc.positionAt(begin + n)
        )
      );
      last = performance.now();
      assert.ok(await vscode.workspace.applyEdit(change));
      samples.bindingKey.push(performance.now() - last);
      if (n > 1) await delay(Math.max(0, 30 - (performance.now() - last)));
    }
    if (process.env.TS_API_TIMING_DIR) {
      work.beforeFinalRequest = host.testing
        .connection()
        .pendingSnapshotCount();
    }
    await query(begin, 'expanded', '', kinds.Field);
    samples.bindingDeletion.push(performance.now() - last);
    await observe('bindingDeletion');
    assert.ok(
      vscode.languages
        .getDiagnostics(uri)
        .some(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            d.code === 'no-incompatible-type-binding' &&
            doc.getText(d.range) === 'count'
        )
    );

    // A real tag, absent from the previous markup, can require one new
    // declaration. Its first use must not scan every export or framework file.
    const tag = doc.getText().indexOf('<x-card-1>') + '<x-card-1'.length;
    assert.ok(tag > '<x-card-1'.length);
    const insert = new vscode.WorkspaceEdit();
    insert.insert(uri, doc.positionAt(tag), '0 .co');
    last = performance.now();
    assert.ok(await vscode.workspace.applyEdit(insert));
    await query(tag + 5, 'count', 'co', kinds.Property);
    samples.newReceiver.push(performance.now() - last);
    await observe('newReceiver');

    // Keep the extension's delay, admission, completion and provider handoff
    // in the sample. Replace only the UI command in an unfocused test host.
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document, doc);
    const continuation = host.testing.coordinator().host.output.continuation;
    const show = continuation.show;
    const initial = doc.getText();
    const insertion = tag + 5;
    const at = doc.positionAt(insertion);
    try {
      for (const [keys, typed, name, kind] of [
        [' it', 'it', 'item-count', kinds.Field],
        [' ?ac', 'ac', 'active', kinds.Field],
        [' @re', 're', 'ready', kinds.Event],
        [' .ac', 'ac', 'active', kinds.Property],
      ]) {
        const opened = Promise.withResolvers();
        const finalVersion = doc.version + keys.length;
        const shown = [];
        continuation.show = () => {
          shown.push(doc.version);
          if (doc.version === finalVersion) opened.resolve();
        };
        editor.selection = new vscode.Selection(at, at);
        await delay(50);
        let cursor = insertion;
        let started;
        for (const letter of keys) {
          started = performance.now();
          assert.ok(
            await editor.edit((edit) =>
              edit.insert(doc.positionAt(cursor), letter)
            )
          );
          const next = doc.positionAt(++cursor);
          editor.selection = new vscode.Selection(next, next);
        }
        await Promise.race([opened.promise, delay(2500)]);
        assert.equal(doc.version, finalVersion);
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
        await query(cursor, name, typed, kind);
        samples.automatic.push(performance.now() - started);
        assert.ok(!continuation.ready);
        await host.orchestration.idle();
        assert.ok(
          await editor.edit((edit) =>
            edit.delete(new vscode.Range(at, doc.positionAt(cursor)))
          )
        );
        await host.orchestration.idle();
        assert.equal(doc.getText(), initial);
      }
    } finally {
      continuation.show = show;
    }
    await observe('automatic');

    // Changing only installed JS must revoke the current attribute mapping.
    const file = join(
      dirname(doc.fileName),
      'node_modules',
      'typing-elements',
      'Button.js'
    );
    const implementation = await readFile(file, 'utf8');
    const position = doc.positionAt(doc.getText().indexOf('.count') - 1);
    const before = host.orchestration.snapshot().runtimes[0].acceptedRevision;
    await writeFile(file, implementation.replace('item-count', 'new-count'));
    await until('edited dependency', async () => {
      await host.orchestration.idle();
      return (
        host.orchestration.snapshot().runtimes[0]?.acceptedRevision > before
      );
    });
    const updated = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      uri,
      position
    );
    assert.deepEqual(
      updated.items
        .filter((item) => ['item-count', 'new-count'].includes(item.label))
        .map((item) => item.label),
      ['new-count']
    );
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
