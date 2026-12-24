import assert from 'node:assert/strict';
import {
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import {join, dirname, sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {ExtensionApi} from '../src/index.js';
import * as vscode from 'vscode';

const root = dirname(import.meta.dirname);
const marker = join(root, 'reload-state.json');
const report = join(root, 'reload-report.json');

interface Observation {
  early: boolean;
  activated: number;
  requested: number;
  answered: number;
}
function save(file: string, value: unknown) {
  writeFileSync(file + '.tmp', JSON.stringify(value));
  renameSync(file + '.tmp', file);
}

async function until<T>(label: string, read: () => T): Promise<NonNullable<T>> {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    const value = read();
    if (value) return value;
    await delay(12);
  }
  throw Error('Timed out waiting for ' + label);
}

async function verifyOpeningQuote(
  doc: vscode.TextDocument,
  position: (text: string, delta: number) => vscode.Position
) {
  const editor = vscode.window.activeTextEditor;
  assert.ok(editor);
  assert.equal(editor.document, doc);
  const old = doc.getText();
  const binding = 'trigger="click"';
  const trigger = 'trigger="';
  const range = new vscode.Range(
    position(binding, 0),
    position(binding, binding.length)
  );
  const tail = '\n        placement="top"';
  assert.ok(await editor.edit((edit) => edit.replace(range, trigger + tail)));
  const caret = position(trigger, trigger.length);
  const choices = await vscode.commands.executeCommand<vscode.CompletionList>(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    caret,
    '"'
  );
  const item = choices.items.find((choice) => choice.label === 'click');
  assert.equal(item?.insertText, 'click"');
  assert.ok(item?.range);
  const text = item.insertText;
  assert.equal(typeof text, 'string');
  const replacement =
    item.range instanceof vscode.Range ? item.range : item.range.replacing;
  assert.ok(replacement.start.isEqual(caret) && replacement.end.isEqual(caret));
  assert.ok(await editor.edit((edit) => edit.replace(replacement, text)));
  assert.equal(doc.getText(), old.replace(binding, binding + tail));
  await vscode.commands.executeCommand('workbench.action.files.revert');
  await until(
    'restored generated document',
    () => !doc.isDirty && doc.getText() === old
  );
}

async function run(context: vscode.ExtensionContext) {
  const folder = vscode.workspace.workspaceFolders?.[0].uri;
  assert.ok(folder);
  const extension = vscode.extensions.getExtension<ExtensionApi>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.equal(context.extensionMode, vscode.ExtensionMode.Development);
  assert.equal(realpathSync(folder.fsPath), join(root, 'reload-workspace'));
  assert.ok(extension, 'Missing installed extension in isolated profile');
  assert.ok(
    realpathSync(extension.extensionPath).startsWith(
      join(root, 'extensions') + sep
    )
  );
  assert.ok(!extension.isActive || !('testing' in extension.exports));
  const files = [
    'apps/catalog/src/selection-preview.ts',
    'apps/playground/rules/src/apply-button.ts',
    'apps/playground/search/src/filters.ts',
  ].map((p) => vscode.Uri.joinPath(folder, p));
  const active = files[files.length - 1];
  const live = (uri: vscode.Uri) =>
    vscode.workspace.textDocuments.find((doc) => doc.uri.fsPath === uri.fsPath);
  const show = async (uri: vscode.Uri) =>
    vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument(uri),
      {preview: false}
    );
  const state = () =>
    extension.isActive ? extension.exports.orchestration.snapshot() : undefined;
  const accepted = (uri: vscode.Uri) => {
    const snapshot = state();
    const owner = snapshot?.documents.find(
      (d) => d.uri === uri.toString(true)
    )?.projectKey;
    return snapshot?.runtimes.find(
      (r) =>
        r.key === owner &&
        !r.stale &&
        r.acceptedRevision > 0 &&
        r.acceptedRevision === r.revision
    );
  };
  const reload = async (runs: Observation[]) => {
    save(marker, {runs, start: Date.now()});
    // VS Code cancels the command when replacing this extension host.
    try {
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'Canceled') throw error;
    }
  };
  if (!existsSync(marker)) {
    for (const uri of files) await show(uri);
    await until('primed tabs', () => files.every(accepted));
    await reload([]);
    return;
  }
  const {start, runs}: {start: number; runs: Observation[]} = JSON.parse(
    readFileSync(marker, 'utf8')
  );
  const early = runs.length === 1;
  const elapsed = () => Date.now() - start;
  const doc = await until(
    'active model',
    () =>
      vscode.window.activeTextEditor?.document.uri.fsPath === active.fsPath &&
      live(active)
  );
  const tabs = vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs.map((t) =>
      t.input instanceof vscode.TabInputText ? t.input.uri.fsPath : undefined
    )
  );
  for (const uri of files) assert.ok(tabs.includes(uri.fsPath), uri.fsPath);
  const checkDormant = () => {
    for (const uri of files.slice(0, -1)) {
      assert.ok(!live(uri), 'Unexpected model for ' + uri.fsPath);
      assert.ok(
        !state()?.documents.some((d) => d.uri === uri.toString(true)),
        'Unexpected routing for ' + uri.fsPath
      );
    }
  };
  assert.ok(doc);
  checkDormant();
  if (early) {
    // Join activation directly. A polling interval can outlast the first
    // project association. The passive reload still checks auto-activation.
    await extension.activate();
  } else {
    await until('analyzer activation', () => extension.isActive);
  }
  const activated = elapsed();
  if (early) {
    const tracked = state()?.documents.find(
      (d) => d.uri === active.toString(true)
    );
    assert.ok(
      !tracked?.projectKey,
      'Startup request ran after project association'
    );
    assert.ok(!accepted(active), 'Startup request ran after publication');
  } else {
    await until(
      'passive analysis and visible diagnostic',
      () =>
        accepted(active) &&
        vscode.languages
          .getDiagnostics(doc.uri)
          .some(
            (item) =>
              item.source === 'ts7-lit-analyzer' &&
              item.code === 'no-incompatible-type-binding' &&
              doc.getText(item.range) === 'trigger'
          )
    );
  }
  const ready = elapsed();
  const position = (text: string, delta: number) => {
    const start = doc.getText().indexOf(text);
    assert.ok(start >= 0, text);
    return doc.positionAt(start + delta);
  };
  const [links, completion] = await Promise.all([
    vscode.commands.executeCommand<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      doc.uri,
      position('<x-popover', 3)
    ),
    vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      position('@hide=', 1),
      '@'
    ),
  ]);
  const answered = elapsed();
  assert.equal(links.length, 1);
  assert.equal(
    links[0].targetUri.fsPath,
    join(folder.fsPath, 'packages/popover/src/popover.ts')
  );
  const item = completion.items.find(
    (i) => typeof i.label !== 'string' && i.label.label === 'position-updated'
  );
  assert.ok(item && typeof item.label !== 'string');
  assert.equal(item.label.description, 'x-popover · CustomEvent<void>');
  assert.ok(accepted(active));
  checkDormant();
  assert.equal(state()!.runtimes.length, 1);
  runs.push({early, activated, requested: ready, answered});
  if (!early) {
    await reload(runs);
    return;
  }
  await verifyOpeningQuote(doc, position);
  await until('restored analysis', () => accepted(active));
  // An existing tab can acquire a model before the editor switches focus.
  await vscode.workspace.openTextDocument(files[0]);
  await until('new model for restored tab', () => accepted(files[0]));
  assert.equal(state()!.documents.length, 2);
  assert.ok(!live(files[1]));
  await show(files[1]);
  await until('activated project', () => accepted(files[1]));
  assert.equal(state()!.documents.length, 3);
  assert.ok(accepted(active));
  save(report, {runs});
}

export function activate(context: vscode.ExtensionContext) {
  void run(context).catch((error) => save(report, {error: error.stack}));
}
