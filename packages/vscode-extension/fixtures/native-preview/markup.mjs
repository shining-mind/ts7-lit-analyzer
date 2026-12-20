import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import {open, until, findings} from './providers.mjs';
import {special} from './markup-fixture.mjs';

export async function run() {
  const doc = await open('markup.ts');
  const host = await vscode.extensions
    .getExtension('ts7-lit-analyzer.ts7-lit-extension')
    .activate();
  const ready = async () => {
    await until('card diagnostic', () =>
      findings(doc).some((item) => doc.getText(item.range) === 'displayName')
    );
    await host.orchestration.idle();
  };
  await ready();
  const execute = vscode.commands.executeCommand;
  const card = vscode.Uri.joinPath(
    vscode.workspace.workspaceFolders[0].uri,
    'card.ts'
  );
  const declaration = await readFile(card.fsPath, 'utf8');
  function at(prefix, delta = 0) {
    const start = doc.getText().indexOf(prefix);
    assert.ok(start >= 0, prefix);
    return doc.positionAt(start + prefix.length + delta);
  }
  async function list(prefix) {
    const result = await execute(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      at(prefix)
    );
    return result.items.filter(
      (item) => item.range && typeof item.insertText === 'string'
    );
  }
  async function inspect() {
    for (const prefix of ['opening <', 'inside <', 'ending <']) {
      for (const trigger of [undefined, '<']) {
        const atCursor = at(prefix);
        const {items} = await execute(
          'vscode.executeCompletionItemProvider',
          doc.uri,
          atCursor,
          trigger
        );
        for (const label of ['div', 'button', 'input', 'x-card']) {
          const matches = items.filter(
            (item) =>
              item.label === label &&
              item.kind === vscode.CompletionItemKind.Class
          );
          assert.equal(matches.length, 1, prefix + label);
          const [item] = matches;
          assert.equal(item.insertText, label);
          assert.ok(
            (item.range.replacing ?? item.range).isEqual(
              new vscode.Range(atCursor, atCursor)
            )
          );
        }
      }
    }
    for (const [prefix, expected] of [
      ['.icons', '(property) .icons: IconType[]'],
      ['slot', '(attribute) slot: string'],
      ['tone', '(attribute) tone'],
      ['?disabled', '(attribute) ?disabled: boolean'],
      ['@click', '(event) @click: MouseEvent'],
      ['@chosen', '(event) @chosen'],
      ['@rated', '(event) @rated: CustomEvent<number>'],
      ['<button ?disabled=${true} @click', '(event) @click: PointerEvent'],
      ['<div class', '(attribute) class: string'],
      ['.displayName', '(property) .displayName:'],
    ]) {
      const result = await execute(
        'vscode.executeHoverProvider',
        doc.uri,
        at(prefix, -1)
      );
      const values = result
        .flatMap((hover) => hover.contents)
        .filter((item) => item.value?.includes(expected));
      assert.equal(values.length, 1, JSON.stringify([prefix, result]));
      assert.ok(!values[0].isTrusted);
      if (prefix === 'tone') {
        assert.match(values[0].value, /Color/);
        assert.doesNotMatch(values[0].value, /tone:/);
      }
      if (prefix === '@chosen') {
        assert.doesNotMatch(values[0].value, /@chosen:|DefinitelyWrong/);
        assert.match(values[0].value, /Selection/);
      }
      if (prefix === '.icons') {
        assert.deepEqual(values[0].value.match(/"[^"]+"/g)?.sort(), [
          '"back"',
          '"barcode"',
          '"faq"',
          '"search"',
        ]);
      }
      if (prefix === '<div class') {
        assert.match(values[0].value, /classes/);
      }
    }
    const events = await list('<x-card @cho');
    for (const [name, type] of [
      ['click', 'MouseEvent'],
      ['chosen', undefined],
      ['rated', 'CustomEvent<number>'],
    ]) {
      const matches = events.filter((item) => item.label === name);
      assert.equal(matches.length, 1, name);
      assert.equal(matches[0].detail, type, name);
    }
    for (const [prefix, name, part] of [
      ['<x-card', 'Card', "@customElement('x-card')"],
      ['</x-card', 'Card', "@customElement('x-card')"],
      ['display-name', 'displayName', '@property({attribute:"display-name"})'],
      ['.displayName', 'displayName', 'displayName?: string;'],
      ['?is-disabled', 'disabled', '@property({type:Boolean'],
      ['.refresh', 'refresh', 'public async refresh(){}'],
      ['@chosen', 'chosen', '@fires {DefinitelyWrong} chosen'],
      ['@click', 'click', '@fires {DefinitelyWrong} click'],
      ['@dismissed', 'dismissed', '@event dismissed'],
      ['@rated', 'rated', 'new CustomEvent<number>("rated"'],
      ['tone', 'tone', '@attr {string} [tone=red]'],
      ['?compact', 'compact', '@attribute compact'],
      ['.initialValue', 'initialValue', '@property initialValue'],
      ['header', 'header', '@slot header'],
    ]) {
      const links = await execute(
        'vscode.executeDefinitionProvider',
        doc.uri,
        at(prefix, -1)
      );
      const matches = links.filter(
        (link) => link.targetUri?.fsPath === card.fsPath
      );
      assert.equal(matches.length, 1, prefix);
      const [link] = matches;
      const offset = (pos) =>
        declaration
          .split('\r\n')
          .slice(0, pos.line)
          .reduce((n, s) => n + s.length + 2, 0) + pos.character;
      const target = (range) =>
        declaration.slice(offset(range.start), offset(range.end));
      assert.equal(target(link.targetSelectionRange), name);
      assert.ok(target(link.targetRange).includes(part));
      assert.equal(
        doc.getText(link.originSelectionRange),
        prefix.replace(/^[</.?@]+/, '')
      );
    }
    for (const [prefix, label] of [
      ['unfinished <x-ca', 'x-card'],
      ['edit <x-card .disp', 'displayName'],
      ['<x-card displ', 'display-name'],
      ['<x-card ?is-d', 'is-disabled'],
      ['<x-card @cho', 'chosen'],
      ['slot="he', 'header'],
      ['size="sm', 'small'],
    ]) {
      const items = await list(prefix);
      assert.equal(
        items.filter((item) => item.label === label).length,
        1,
        prefix
      );
    }
    for (const prefix of ['label="zz\n', '?enabled=${', '?enabled=']) {
      assert.equal(
        (await list(prefix)).filter(
          (item) => item.kind === vscode.CompletionItemKind.EnumMember
        ).length,
        0,
        prefix
      );
    }
    const quoted = await list('label="zzdouble');
    assert.ok(
      quoted.some((item) => item.label === '""' && item.insertText === '')
    );
    const unquoted = (await list('label=zzwords')).filter(
      (item) => item.kind === vscode.CompletionItemKind.EnumMember
    );
    assert.deepEqual(
      unquoted.map((item) => item.label).sort(),
      special.map(([value]) => value).sort()
    );
    const repeated = await execute(
      'vscode.executeDefinitionProvider',
      doc.uri,
      at('@repeat', -1)
    );
    const matches = repeated.filter(
      (link) => link.targetUri?.fsPath === card.fsPath
    );
    assert.equal(matches.length, 2);
    assert.notEqual(
      matches[0].targetSelectionRange.start.line,
      matches[1].targetSelectionRange.start.line
    );
    for (const prefix of ['<div class', '<button ?disabled=${true} @click']) {
      const links = await execute(
        'vscode.executeDefinitionProvider',
        doc.uri,
        at(prefix, -1)
      );
      assert.ok(!links.some((link) => link.targetUri?.fsPath === card.fsPath));
    }
    for (const [attr, expected] of [
      ['score', ['1', '2']],
      ['level', ['1', '2']],
      ['amount', ['1', '2']],
      ['size', ['large', 'small']],
      ['plain', ['large', 'small']],
      ['alias', ['large', 'small']],
      ['wrong', []],
      ['offonly', []],
      ['enabled', ['true']],
      ['flag', ['true']],
      ['opaque', []],
      ['draggable', ['false', 'true']],
    ]) {
      const items = await list(attr + '="');
      assert.deepEqual(
        items
          .filter((item) => item.kind === vscode.CompletionItemKind.EnumMember)
          .map((item) => item.label)
          .sort(),
        expected,
        attr
      );
    }
  }
  await inspect();
  // A link computed on the old consumer must not survive the asynchronous read.
  const owner = host.testing.coordinator();
  const resident = owner.runtimes.get(
    owner.associations.get(doc.uri.toString(true))
  ).serverProject;
  const original = resident.sourceText.bind(resident);
  const release = Promise.withResolvers();
  let reading = false;
  resident.sourceText = async (file) => {
    const text = await original(file);
    if (file === card.fsPath) {
      reading = true;
      await release.promise;
    }
    return text;
  };
  const pending = execute(
    'vscode.executeDefinitionProvider',
    doc.uri,
    at('.displayName', -1)
  );
  try {
    await until('paused target read', () => reading);
    const change = new vscode.WorkspaceEdit();
    change.insert(doc.uri, new vscode.Position(0, 0), '// moved origin\n');
    assert.ok(await vscode.workspace.applyEdit(change));
  } finally {
    resident.sourceText = original;
    release.resolve();
  }
  assert.ok(
    !(await pending).some((link) => link.targetUri?.fsPath === card.fsPath)
  );
  await ready();
  const previous = host.testing.connection();
  await execute('typescript.native-preview.restart');
  await until(
    'new client',
    () => host.testing.connection() && host.testing.connection() !== previous
  );
  await ready();
  await inspect();
  const acceptCommands = process.env.LIT_TEST_SHOW_WINDOW === '1';
  const editor = await vscode.window.showTextDocument(doc, {
    preview: false,
    preserveFocus: false,
  });
  await execute('workbench.action.closeOtherEditors');
  await execute('workbench.action.focusFirstEditorGroup');
  assert.equal(editor.document, doc);
  if (acceptCommands) {
    await verifyTyping(editor, host, at('rapid '), card);
  }
  const output = host.testing.coordinator().host.output;
  const publish = output.publish.bind(output);
  let version = doc.version;
  output.publish = (results, versions) => {
    const outcome = publish(results, versions);
    const accepted = outcome === true || outcome.status === 'accepted';
    if (
      accepted &&
      results.some((result) => result.fileName === doc.fileName)
    ) {
      version = [...versions.values()].find(
        (item) => item.uri === doc.uri.toString(true)
      ).version;
    }
    return outcome;
  };
  async function accept(prefix, typed, insert, decoded) {
    const before = doc.getText();
    const cursor = at(prefix);
    const end = doc.offsetAt(cursor);
    editor.selection = new vscode.Selection(cursor, cursor);
    editor.revealRange(editor.selection);
    const options = await list(prefix);
    assert.ok(
      options.some((item) => item.insertText === insert),
      JSON.stringify([prefix, options.map((item) => item.insertText)])
    );
    if (!acceptCommands) {
      return;
    }
    for (const wait of [300, 900]) {
      await execute('editor.action.triggerSuggest');
      await delay(wait);
      await execute('acceptSelectedSuggestion');
      await delay(80);
      if (doc.getText() !== before) break;
    }
    await until('accepted ' + prefix, () => doc.getText() !== before);
    assert.equal(
      doc.getText(),
      before.slice(0, end - typed.length) + insert + before.slice(end),
      prefix
    );
    await until('published edit ' + prefix, () => version === doc.version);
    await ready();
    console.log('Accepted suggestion', prefix);
    if (decoded === undefined) return;
    const active = host.testing.coordinator();
    const project = active.runtimes.get(
      active.associations.get(doc.uri.toString(true))
    ).serverProject;
    const result = project.templates.current();
    const binding = result.documents
      .flatMap((item) => item.bindings)
      .find((item) => item.valueRange?.start === end - typed.length);
    assert.deepEqual(binding?.strings, [decoded], prefix);
    const template = result.documents.find((item) =>
      item.bindings.includes(binding)
    );
    assert.ok(template.virtualText.includes(insert));
    if (['amount="', 'score="', 'level="'].includes(prefix))
      assert.equal(Number(binding.strings[0]), 1);
    if (['enabled="tr', 'flag="tr'].includes(prefix))
      assert.equal(binding.strings[0] !== null, true);
    assert.ok(
      !result.diagnostics.some(
        (item) =>
          item.source === 'no-incompatible-type-binding' &&
          item.range.start >= binding.nameRange.start &&
          item.range.start < binding.valueRange.end
      ),
      prefix
    );
    if (prefix.startsWith('label=')) {
      assert.equal(template.elements.length, 1);
      assert.equal(template.bindings.length, prefix[6] === 'z' ? 1 : 2);
      assert.equal(
        template.mappings.filter((m) => m.kind === 'interpolation').length,
        prefix[6] === 'z' ? 0 : 1
      );
    }
  }
  for (const [value, encoded] of special) {
    const typed = value.match(/^[a-z]+/)[0];
    for (const quote of typed === 'zzwords' ? [''] : ['"', "'"]) {
      await accept('label=' + quote + typed, typed, encoded, value);
    }
  }
  await accept('size="sm', 'sm', 'small', 'small');
  await accept('draggable="fa', 'fa', 'false', 'false');
  await accept('slot="he', 'he', 'header', 'header');
  for (const name of ['amount', 'score', 'level']) {
    await accept(name + '="', '', '1', '1');
  }
  for (const name of ['enabled', 'flag']) {
    await accept(name + '="tr', 'tr', 'true', 'true');
  }
  for (const [prefix, typed, name] of [
    ['unfinished <x-ca', 'x-ca', 'x-card'],
    ['edit <x-card .disp', 'disp', 'displayName'],
    ['<x-card displ', 'displ', 'display-name'],
    ['<x-card ?is-d', 'is-d', 'is-disabled'],
    ['<x-card @cho', 'cho', 'chosen'],
  ]) {
    await accept(prefix, typed, name);
  }
  console.log(
    acceptCommands
      ? 'Verified editor suggestion acceptance'
      : 'Skipped focus-dependent suggestion acceptance. Re-run --markup with LIT_TEST_SHOW_WINDOW=1.'
  );
}

async function verifyTyping(editor, host, cursor, card) {
  const other = await vscode.workspace.openTextDocument(card);
  await host.orchestration.idle();
  const doc = editor.document;
  const execute = vscode.commands.executeCommand;
  const coordinator = host.testing.coordinator();
  const original = coordinator.feature.bind(coordinator);
  const before = doc.getText();
  const start = doc.offsetAt(cursor);
  for (const [prefix, name] of [
    ['di', 'div'],
    ['bu', 'button'],
    ['x-ca', 'x-card'],
    ['di', undefined],
  ]) {
    await execute('hideSuggestWidget');
    editor.selection = new vscode.Selection(cursor, cursor);
    editor.revealRange(editor.selection);
    await delay(120);
    const release = Promise.withResolvers();
    let pending = false;
    let continuation;
    coordinator.feature = async (...args) => {
      if (
        args[0].fsPath === doc.fileName &&
        (!pending || !name || prefix === 'bu')
      ) {
        if (pending) continuation = args[2];
        pending = true;
        await release.promise;
      }
      return original(...args);
    };
    try {
      await execute('type', {text: '<'});
      assert.equal(doc.getText()[start], '<', 'typed opening delimiter');
      await until('automatic tag trigger', () => pending);
      if (prefix === 'bu') {
        await execute(
          'vscode.executeCompletionItemProvider',
          other.uri,
          other.positionAt(0)
        );
      }
      for (const text of prefix) {
        await execute('type', {text});
        if (prefix === 'bu' && text === 'b') {
          await until('first retry held', () => !!continuation);
        }
      }
      if (!name) {
        await until('continuation held', () => !!continuation);
        assert.equal(continuation.aborted, false);
        await execute('cursorLeft');
        await until('continuation cancelled', () => continuation.aborted);
        await execute('cursorRight');
      }
    } finally {
      coordinator.feature = original;
      release.resolve();
    }
    await delay(800);
    if (name === 'div') {
      // The pinned editor initially selects dialog for this prefix.
      await execute('selectNextSuggestion');
      await delay(150);
    }
    await execute('acceptSelectedSuggestion');
    await delay(150);
    assert.equal(
      doc.getText(),
      before.slice(0, start) + '<' + (name ?? prefix) + before.slice(start),
      'automatic acceptance ' + prefix
    );
    assert.ok(
      await editor.edit((edit) =>
        edit.delete(
          new vscode.Range(
            cursor,
            doc.positionAt(start + (name ?? prefix).length + 1)
          )
        )
      )
    );
    await host.orchestration.idle();
  }
  const settings = vscode.workspace.getConfiguration('editor', doc);
  const target = vscode.ConfigurationTarget.WorkspaceFolder;
  const key = 'suggestOnTriggerCharacters';
  const previous = settings.inspect(key).workspaceFolderValue;
  try {
    await settings.update(key, false, target);
    await until(
      'disabled triggers',
      () => vscode.workspace.getConfiguration('editor', doc).get(key) === false
    );
    await execute('hideSuggestWidget');
    editor.selection = new vscode.Selection(cursor, cursor);
    await delay(120);
    for (const text of '<bu') await execute('type', {text});
    await delay(800);
    await execute('acceptSelectedSuggestion');
    await delay(150);
    assert.equal(
      doc.getText(),
      before.slice(0, start) + '<bu' + before.slice(start)
    );
    const {items} = await execute(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      doc.positionAt(start + 3)
    );
    assert.ok(
      items.some(
        (item) =>
          item.label === 'button' &&
          item.kind === vscode.CompletionItemKind.Class
      )
    );
    assert.ok(
      await editor.edit((edit) =>
        edit.delete(new vscode.Range(cursor, doc.positionAt(start + 3)))
      )
    );
    await host.orchestration.idle();
  } finally {
    await settings.update(key, previous, target);
  }
  console.log('Verified rapid opening tags');
}
