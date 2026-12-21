import assert from 'node:assert/strict';
import {readFile, realpath} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';

const execute = vscode.commands.executeCommand;
const label = (item) =>
  typeof item.label === 'string' ? item.label : item.label.label;

async function open(folder, name) {
  const doc = await vscode.workspace.openTextDocument(
    vscode.Uri.joinPath(folder, name)
  );
  await vscode.window.showTextDocument(doc, {preview: false});
  return doc;
}

function position(doc, text, offset) {
  const start = doc.getText().indexOf(text);
  assert.ok(start >= 0, text);
  return doc.positionAt(start + offset);
}

async function completions(doc, needle) {
  const {items} = await execute(
    'vscode.executeCompletionItemProvider',
    doc.uri,
    position(doc, needle, needle.length - 1)
  );
  return items.filter(
    (item) => item.range && typeof item.insertText === 'string'
  );
}

function expectNames(items, names, replaced) {
  for (const name of names) {
    const matches = items.filter((item) => label(item) === name);
    assert.equal(
      matches.length,
      1,
      JSON.stringify({name, names: items.map(label)})
    );
    const [item] = matches;
    assert.equal(item.insertText, name);
    assert.equal(replaced(item.range.replacing ?? item.range), true, name);
  }
}

// Both the development host and the unpacked VSIX must provide real
// attribute edits. A working property hover alone does not establish that.
export async function verifyActions(folder, until) {
  const doc = await open(folder, 'action.ts');
  const main = '<x-action >';
  await until('action component metadata', async () =>
    (await completions(doc, main)).some((item) => label(item) === 'variant')
  );
  const items = await completions(doc, main);
  expectNames(
    items,
    [
      'busy',
      'disabled',
      'kind',
      'quiet',
      'shape',
      'size',
      'value',
      'variant',
      'width',
    ],
    (span) => span.isEmpty
  );
  assert.ok(
    !items.some((item) =>
      ['buildtheme', 'defaults', 'styles'].includes(label(item))
    )
  );
  expectNames(
    await completions(doc, '<x-action sha>'),
    ['shape'],
    (span) => doc.getText(span) === 'sha'
  );
  expectNames(
    await completions(doc, '<x-action ?>'),
    ['busy', 'disabled', 'quiet'],
    (span) => span.isEmpty
  );
  expectNames(
    await completions(doc, '<x-simple-action >'),
    ['label', 'variant', 'size', 'shape', 'width'],
    (span) => span.isEmpty
  );
  for (const [field, count, example] of [
    ['variant', 14, 'outline'],
    ['shape', 8, 'pill'],
    ['size', 5, 'xs'],
  ]) {
    const choices = (await completions(doc, field + '=""')).filter(
      (item) => item.kind === vscode.CompletionItemKind.EnumMember
    );
    assert.equal(choices.length, count, field);
    assert.equal(new Set(choices.map(label)).size, count, field);
    expectNames(choices, [example], (span) => span.isEmpty);
  }
  const workspace = vscode.workspace.workspaceFolders[0].uri;
  const target = await realpath(
    join(workspace.fsPath, 'node_modules/@demo/actions/dist/base/base.d.ts')
  );
  const declarations = (await readFile(target, 'utf8')).split(/\r?\n/);
  for (const binding of ['variant="outline"', '.variant=']) {
    const pos = position(doc, binding, 2);
    const hover = await execute('vscode.executeHoverProvider', doc.uri, pos);
    assert.ok(
      hover
        .flatMap((h) => h.contents)
        .some(
          (c) =>
            c.value?.includes('type Variant =') &&
            c.value.match(/"[^"]+"/g)?.length === 14
        ),
      binding
    );
    const links = await execute(
      'vscode.executeDefinitionProvider',
      doc.uri,
      pos
    );
    assert.equal(links.length, 1, binding);
    const [link] = links;
    assert.equal(link.targetUri.fsPath, target);
    const {start, end} = link.targetSelectionRange;
    assert.equal(
      declarations[start.line].slice(start.character, end.character),
      'variant'
    );
  }

  const maps = await open(folder, 'maps.ts');
  await until('inherited static maps', async () =>
    (await completions(maps, '<x-mapped-simple >')).some(
      (item) => label(item) === 'label'
    )
  );
  for (const [tag, names] of [
    ['x-mapped-simple', ['label', 'shape', 'size', 'width']],
    ['x-mapped-action', ['caption', 'shape', 'size', 'width']],
    ['x-unrelated-action', []],
  ]) {
    const offered = await completions(maps, '<' + tag + ' >');
    assert.ok(
      offered.some((item) => label(item) === 'hidden'),
      tag
    );
    const candidates = [
      'caption',
      'label',
      'shape',
      'size',
      'variant',
      'width',
    ];
    assert.deepEqual(
      offered
        .map(label)
        .filter((name) => candidates.includes(name))
        .sort(),
      names,
      tag
    );
  }
  // A sibling's attribute:false is local to that owner, even after the
  // second document has enriched the same project.
  for (const original of [main, '<x-simple-action >']) {
    const again = await completions(doc, original);
    expectNames(again, ['variant'], (span) => span.isEmpty);
    assert.ok(!again.some((item) => label(item) === 'caption'), original);
  }
  console.log(
    'Verified inherited attributes, values, field definitions and isolated static maps'
  );
}
