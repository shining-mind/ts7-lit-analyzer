import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {activeSDK} from '../2026-12-21-performance-probes/active-sdk.mjs';

const mode = process.env.MODE;
const execute = vscode.commands.executeCommand;

async function open(name) {
  const doc = await vscode.workspace.openTextDocument(
    vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, name)
  );
  await vscode.window.showTextDocument(doc, {preview: false});
  return doc;
}

function diagnostics(doc) {
  return vscode.languages
    .getDiagnostics(doc.uri)
    .map(({source, code, message, range, severity}) => ({
      source,
      code,
      message,
      range,
      severity,
      text: doc.getText(range),
    }));
}

async function lookup(doc, binding) {
  const start = doc.getText().indexOf(binding);
  assert.ok(start >= 0);
  const point = doc.positionAt(start + 2);
  const hovers = await execute('vscode.executeHoverProvider', doc.uri, point);
  const definitions = await execute(
    'vscode.executeDefinitionProvider',
    doc.uri,
    point
  );
  const targets = [];
  for (const link of definitions) {
    const uri = link.targetUri ?? link.uri;
    const range = link.targetSelectionRange ?? link.targetRange ?? link.range;
    const target = await vscode.workspace.openTextDocument(uri);
    targets.push({
      file: basename(uri.fsPath),
      range,
      text: target.getText(range),
    });
  }
  return {
    binding,
    point,
    hovers: hovers.map((h) => h.contents.map((c) => c.value ?? c)),
    targets,
  };
}

async function inspect(doc, binding, prefix) {
  const details = await lookup(doc, binding);
  const start = doc.getText().indexOf(binding);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    doc.uri,
    new vscode.Range(
      doc.positionAt(start),
      doc.positionAt(start + binding.length)
    ),
    prefix
  );
  assert.ok(await vscode.workspace.applyEdit(edit));
  await delay(700);
  const list = await execute(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    doc.positionAt(start + prefix.length)
  );
  const completions = [];
  for (const item of list.items) {
    const label =
      typeof item.label === 'string' ? item.label : item.label.label;
    if (label === binding || label === binding.slice(1)) {
      const range = item.range?.replacing ?? item.range;
      completions.push({
        label,
        range,
        replaces: range && doc.getText(range),
        insert: item.insertText,
      });
    }
  }
  return {...details, completions};
}

export async function run() {
  const counter = await open('example.ts');
  const buttons = await open('buttons.ts');
  const analyzer = mode === 'legacy' || mode === 'ts7';
  for (let i = 0; i < 100; i++) {
    if (
      diagnostics(buttons).some((d) => d.code === 2322) &&
      (!analyzer || diagnostics(counter).some((d) => d.text.includes('count')))
    ) {
      break;
    }
    await delay(150);
  }
  await delay(1000);
  const sdk = mode === 'classic' ? undefined : await activeSDK(mode);
  assert.ok(
    diagnostics(buttons).some(
      (d) => d.code === 2322 && d.text.includes('value')
    ),
    'TypeScript must check the property on the installed Material button'
  );
  if (analyzer) {
    assert.ok(diagnostics(counter).some((d) => d.text.includes('count')));
  }
  const report = {
    mode,
    editor: vscode.version,
    nativePreviewInstalled: !!vscode.extensions.getExtension(
      'TypeScriptTeam.native-preview'
    ),
    legacy:
      vscode.extensions.getExtension('runem.lit-plugin')?.packageJSON.version,
    counter: diagnostics(counter),
    buttons: diagnostics(buttons),
  };
  report.typescript = await lookup(buttons, 'value = itemId');
  report.initial = await lookup(buttons, '.value');
  await delay(3500);
  report.afterWait = diagnostics(buttons);
  report.material = await inspect(buttons, '.value', '.va');
  report.href = await inspect(buttons, '.href', '.hr');
  await vscode.window.showTextDocument(counter);
  report.local = await inspect(counter, '.count', '.co');
  const current = counter.getText();
  const fixed = current.replace(".co=${'bad'}", '.count=${2}');
  assert.notEqual(fixed, current);
  const fix = new vscode.WorkspaceEdit();
  fix.replace(
    counter.uri,
    new vscode.Range(counter.positionAt(0), counter.positionAt(current.length)),
    fixed
  );
  assert.ok(await vscode.workspace.applyEdit(fix));
  await delay(1200);
  report.corrected = diagnostics(counter);
  report.sdk = sdk?.();
  await writeFile(process.env.RESULT, JSON.stringify(report));
  await execute('workbench.action.revertAndCloseActiveEditor');
  await execute('workbench.action.revertAndCloseActiveEditor');
}
