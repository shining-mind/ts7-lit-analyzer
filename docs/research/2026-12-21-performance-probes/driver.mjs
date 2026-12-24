import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {activeSDK} from './active-sdk.mjs';

const mode = process.env.PERF_MODE;
const now = () => performance.now();

async function change(doc, offset, before, after) {
  const prior = doc.getText();
  assert.ok(prior.startsWith(before, offset));
  const version = doc.version;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    doc.uri,
    new vscode.Range(
      doc.positionAt(offset),
      doc.positionAt(offset + before.length)
    ),
    after
  );
  assert.ok(await vscode.workspace.applyEdit(edit));
  assert.equal(doc.version, version + 1);
  assert.equal(
    doc.getText(),
    prior.slice(0, offset) + after + prior.slice(offset + before.length)
  );
}

async function verified(doc, offset, expected, prefix, trigger) {
  const version = doc.version;
  for (let attempt = 1; attempt <= (trigger ? 700 : 30); attempt++) {
    const list = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      doc.positionAt(offset),
      attempt === 1 ? trigger : undefined
    );
    assert.equal(doc.version, version);
    const item = list?.items.find((suggestion) => {
      const label =
        typeof suggestion.label === 'string'
          ? suggestion.label
          : suggestion.label.label;
      return label.replace(/^[@.]/, '') === expected;
    });
    if (item) {
      const range = item.range?.replacing ?? item.range;
      assert.ok(range);
      assert.equal(doc.offsetAt(range.start), offset - prefix.length);
      assert.equal(doc.offsetAt(range.end), offset);
      assert.equal(doc.getText(range), prefix);
      assert.equal(item.insertText, expected);
      if (item.textEdit) assert.equal(item.textEdit.newText, expected);
      return attempt;
    }
    await delay(trigger ? 40 : 35);
  }
  throw new Error(
    mode + ' did not provide ' + expected + ' at ' + doc.positionAt(offset).line
  );
}

export async function run() {
  const uri = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'apps/playground/search/src/filters.ts'
  );
  const source = await readFile(uri.fsPath, 'utf8');
  const extension = vscode.extensions.getExtension(
    mode === 'legacy'
      ? 'runem.lit-plugin'
      : 'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const edits = Number(process.env.PERF_EDITS);
  const trace = process.env.PERF_TRACE === '1' ? [] : undefined;
  let restoreTrace;
  const times = {},
    attempts = {};
  const record = (key, start, count) => {
    (times[key] ??= []).push(now() - start);
    (attempts[key] ??= []).push(count);
  };
  const event = '@ @hide=';
  const eventName = 'position-updated';
  const opening = now();
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  assert.equal(doc.isDirty, false);
  assert.equal(
    vscode.workspace.getConfiguration('files', doc).get('autoSave'),
    'off'
  );
  try {
    const start = source.indexOf('@hide=');
    assert.ok(start > 0);
    await change(doc, start, '', '@ ');
    record('cold', opening, await verified(doc, start + 1, eventName, '', '@'));
    const sdk = await activeSDK(mode);
    if (trace) {
      const {logger} = extension.exports.testing;
      assert.ok(logger.debugEnabled);
      const original = logger.debug;
      logger.debug = function (event, fields) {
        if (event.startsWith('work.')) {
          const data = {...fields};
          delete data.file;
          delete data.checked;
          trace.push({at: now(), event, ...data});
        }
        original.call(this, event, fields);
      };
      restoreTrace = () => {
        logger.debug = original;
      };
    }
    const current = doc.getText();
    await delay(600);
    // Keep an empty token after the caret. Never compare a popup with
    // the wrong edit range or an unrelated built-in word suggestion.
    for (const [kind, before, after, prefix, expected] of [
      ['event', event, '@p @hide=', '@', eventName],
      ['property', '.op=', '.ope=', '.op', 'open'],
      ['tag', '<x-popo >', '<x-popov >', '<x-popo', 'x-popover'],
      ['material', '.chec=', '.check=', '.chec', 'checked'],
    ]) {
      if (kind !== 'event') {
        const original = prefix[0] + expected + before.slice(prefix.length);
        const offset = current.indexOf(original);
        assert.ok(offset > 0, original);
        await change(doc, offset, original, after);
        await delay(800);
      }
      const initial = doc.getText();
      const position =
        initial.indexOf(kind === 'event' ? before : after) + prefix.length;
      assert.ok(position > prefix.length, kind);
      for (let i = 0; i < edits; i++) {
        const insert = kind === 'event' ? i % 2 === 0 : i % 2 === 1;
        const key = kind + (insert ? 'Insert' : 'Delete');
        const code = after[prefix.length];
        const offset = position + Number(insert);
        const token = prefix.slice(1) + (insert ? code : '');
        const began = now();
        await change(doc, position, insert ? '' : code, insert ? code : '');
        const applied = trace && now();
        record(key, began, await verified(doc, offset, expected, token));
        if (trace)
          trace.push({
            key,
            version: doc.version,
            start: began,
            applied,
            end: now(),
          });
        await delay(60);
        const warm = now();
        record(
          kind + 'Warm',
          warm,
          await verified(doc, offset, expected, token)
        );
      }
      assert.equal(doc.getText(), initial);
      if (kind !== 'event') {
        await change(
          doc,
          position - prefix.length,
          after,
          prefix[0] + expected + before.slice(prefix.length)
        );
        await delay(600);
      }
      assert.equal(doc.getText(), current);
      await delay(220);
    }
    for (const [kind, before, after] of [
      ['method', 'if (this.opened)', 'if (!!this.opened)'],
      ['whitespace', 'if (this.opened)', 'if (this.opened )'],
      ['inferred', 'value !== this.opened', 'value === this.opened'],
      ['api', 'opened = true;', 'opened: boolean | undefined = true;'],
      ['incomplete', '    this.close();', '    this.'],
      [
        'comment',
        '  private renderBadge',
        '  /** Draw a badge. */\n  private renderBadge',
      ],
      [
        'import',
        '    this.close();',
        "    void import('./missing.js'); this.close();",
      ],
    ]) {
      const offset = current.indexOf(before);
      assert.ok(offset > 0, kind);
      for (let i = 0; i < edits; i++) {
        const start = now();
        await change(
          doc,
          offset,
          i % 2 ? after : before,
          i % 2 ? before : after
        );
        const applied = trace && now();
        const at = doc.getText().indexOf(event);
        assert.ok(at > 0);
        record(kind, start, await verified(doc, at + 1, eventName, ''));
        if (trace)
          trace.push({
            key: kind,
            version: doc.version,
            start,
            applied,
            end: now(),
          });
        await delay(105);
      }
      assert.equal(doc.getText(), current);
      await delay(300);
    }
    await writeFile(
      process.env.PERF_RESULT,
      JSON.stringify({
        mode,
        editor: vscode.version,
        sdk: sdk(),
        times,
        attempts,
        trace,
      })
    );
  } finally {
    restoreTrace?.();
    if (doc.isDirty)
      await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(await readFile(uri.fsPath, 'utf8'), source);
  }
}
