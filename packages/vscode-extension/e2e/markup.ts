import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';
import type {TestHost} from '../test/helpers/host-api.js';

import {
  completionLabel,
  open,
  until,
  findings,
  replacementRange,
} from './providers.js';
import {special} from '../test/helpers/markup-fixture.js';

type At = (prefix: string, delta?: number) => vscode.Position;

export async function run() {
  const doc = await open('markup.ts');
  const extension = vscode.extensions.getExtension<TestHost>(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  assert.ok(extension);
  const host = await extension.activate();
  const ready = async () => {
    await until('card diagnostic', () =>
      findings(doc).some((item) => doc.getText(item.range) === 'displayName')
    );
    await host.orchestration.idle();
  };
  await ready();
  const execute = vscode.commands.executeCommand;
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  const card = vscode.Uri.joinPath(folder.uri, 'card.ts');
  const declaration = await readFile(card.fsPath, 'utf8');
  function at(prefix: string, delta = 0) {
    const start = doc.getText().indexOf(prefix);
    assert.ok(start >= 0, prefix);
    return doc.positionAt(start + prefix.length + delta);
  }
  async function list(prefix: string) {
    const result = await execute<vscode.CompletionList>(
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
        const {items} = await execute<vscode.CompletionList>(
          'vscode.executeCompletionItemProvider',
          doc.uri,
          atCursor,
          trigger
        );
        for (const label of ['div', 'button', 'input', 'x-card']) {
          const matches = items.filter(
            (item) =>
              completionLabel(item) === label &&
              item.kind === vscode.CompletionItemKind.Class
          );
          assert.equal(matches.length, 1, prefix + label);
          const [item] = matches;
          assert.equal(item.insertText, label);
          assert.ok(
            replacementRange(item).isEqual(new vscode.Range(atCursor, atCursor))
          );
        }
      }
    }
    for (const [prefix, expected] of [
      ['<svg viewBox', '(attribute) viewBox: string'],
      ['<circle', '(tag) circle: SVGCircleElement'],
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
      const result = await execute<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        doc.uri,
        at(prefix, -1)
      );
      const values = result
        .flatMap((hover) => hover.contents)
        .filter(
          (item) => typeof item !== 'string' && item.value.includes(expected)
        );
      assert.equal(values.length, 1, JSON.stringify([prefix, result]));
      const [value] = values;
      assert.ok(value);
      assert.ok(typeof value !== 'string');
      assert.ok(!('isTrusted' in value && value.isTrusted));
      if (prefix === 'tone') {
        assert.match(value.value, /Color/);
        assert.doesNotMatch(value.value, /tone:/);
      }
      if (prefix === '@chosen') {
        assert.doesNotMatch(value.value, /@chosen:|DefinitelyWrong/);
        assert.match(value.value, /Selection/);
      }
      if (prefix === '.icons') {
        assert.deepEqual(value.value.match(/"[^"]+"/g)?.sort(), [
          '"back"',
          '"barcode"',
          '"faq"',
          '"search"',
        ]);
      }
      if (prefix === '<div class') {
        assert.match(value.value, /classes/);
        assert.doesNotMatch(value.value, /&nbsp;/);
      }
    }
    for (const [prefix, labels] of [
      [
        'priority <x-card @',
        ['chosen', 'click', 'rated', 'repeat', 'dismissed', 'abort'],
      ],
      ['edit <x-card .disp', ['displayName', 'size', 'disabled']],
      ['<x-card displ', ['display-name', 'size', 'is-disabled', 'class']],
      ['<x-card ?is-d', ['enabled', 'flag', 'is-disabled', 'hidden']],
    ] as const) {
      const items = await list(prefix);
      let previous = '';
      for (const label of labels) {
        const matches = items.filter((item) => completionLabel(item) === label);
        assert.equal(matches.length, 1, prefix + ' ' + label);
        const [match] = matches;
        assert.ok(match);
        const key = match.sortText;
        assert.ok(
          key && previous < key,
          JSON.stringify({prefix, label, previous, key})
        );
        previous = key;
      }
    }

    const events = await list('<x-card @cho');
    const abort = events.find((i) => completionLabel(i) === 'abort');
    const repeat = events.find((i) => completionLabel(i) === 'repeat');
    assert.ok(abort && repeat);
    assert.ok(typeof repeat.label !== 'string');
    assert.equal(abort.label, 'abort');
    assert.equal(repeat.label.description, 'x-card');
    const display = (await list('edit <x-card .disp')).find(
      (i) => completionLabel(i) === 'displayName'
    );
    assert.ok(display);
    assert.ok(display.documentation instanceof vscode.MarkdownString);
    assert.ok(!display.documentation.isTrusted);
    assert.ok(display.documentation.value.includes('Display 😀 '));
    assert.doesNotMatch(
      display.documentation.value,
      /&nbsp;|\]\(command:danger\)/
    );
    for (const [name, type] of [
      ['click', 'MouseEvent'],
      ['chosen', undefined],
      ['rated', 'CustomEvent<number>'],
    ] as const) {
      const matches = events.filter((item) => completionLabel(item) === name);
      assert.equal(matches.length, 1, name);
      assert.ok(matches[0]);
      assert.ok(typeof matches[0].label !== 'string');
      assert.equal(matches[0].detail, type, name);
      assert.equal(
        matches[0].label.description,
        'x-card · ' + (type ?? 'DefinitelyWrong')
      );
      assert.equal(matches[0].insertText, name);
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
      const links = await execute<vscode.DefinitionLink[]>(
        'vscode.executeDefinitionProvider',
        doc.uri,
        at(prefix, -1)
      );
      const matches = links.filter(
        (link) => link.targetUri?.fsPath === card.fsPath
      );
      assert.equal(matches.length, 1, prefix);
      const [link] = matches;
      const offset = (pos: vscode.Position) =>
        declaration
          .split('\r\n')
          .slice(0, pos.line)
          .reduce((n, s) => n + s.length + 2, 0) + pos.character;
      const target = (range: vscode.Range) =>
        declaration.slice(offset(range.start), offset(range.end));
      assert.ok(link.targetSelectionRange);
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
        items.filter((item) => completionLabel(item) === label).length,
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
    for (const [prefix, name, target] of [
      ['<circle', 'circle', 'SVGCircleElement'],
      ['<svg viewBox', 'viewBox', 'viewBox'],
    ]) {
      const links = await execute<vscode.DefinitionLink[]>(
        'vscode.executeDefinitionProvider',
        doc.uri,
        at(prefix, -1)
      );
      const link = links.find((item) =>
        item.targetUri?.fsPath.endsWith('lib.dom.d.ts')
      );
      assert.ok(link, JSON.stringify([prefix, links]));
      assert.equal(doc.getText(link.originSelectionRange), name);
      const dom = await vscode.workspace.openTextDocument(link.targetUri);
      assert.equal(dom.getText(link.targetSelectionRange), target);
    }

    const repeated = await execute<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      doc.uri,
      at('@repeat', -1)
    );
    const matches = repeated.filter(
      (link) => link.targetUri?.fsPath === card.fsPath
    );
    assert.equal(matches.length, 2);
    assert.ok(
      matches[0]?.targetSelectionRange && matches[1]?.targetSelectionRange
    );
    assert.notEqual(
      matches[0].targetSelectionRange.start.line,
      matches[1].targetSelectionRange.start.line
    );
    for (const prefix of ['<div class', '<button ?disabled=${true} @click']) {
      const links = await execute<vscode.DefinitionLink[]>(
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
    ] as const) {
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
  await verifySavedValues(doc, host, at);
  await ready();
  // A link computed on the old consumer must not survive the asynchronous read.
  const owner = host.testing.coordinator();
  const projectKey = owner.associations.get(doc.uri.toString(true));
  assert.ok(projectKey);
  const runtime = owner.runtimes.get(projectKey);
  assert.ok(runtime?.serverProject);
  const resident = runtime.serverProject;
  const original = resident.sourceText.bind(resident);
  const release = Promise.withResolvers<void>();
  let reading = false;
  resident.sourceText = async (file) => {
    const text = await original(file);
    if (file === card.fsPath) {
      reading = true;
      await release.promise;
    }
    return text;
  };
  const pending = execute<vscode.DefinitionLink[]>(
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
  await verifyOpeningHandoff(editor, host, at('rapid '));
  await verifyPausedDeletion(editor, host, at('<x-card ?enabled=${true'));
  await verifyAutomaticRequests(editor, host, at);
  await verifyAutomaticValues(editor, host, at);
  if (acceptCommands) {
    await verifyTyping(editor, host, at('rapid '), card);
    await verifyBindingTyping(editor, host, at);
    await verifyValueTyping(editor, host, at);
  }
  const output = host.testing.coordinator().host.output;
  const publish = output.publish.bind(output);
  let version = doc.version;
  output.publish = (results, versions, ...other) => {
    const outcome = publish(results, versions, ...other);
    const accepted = outcome.status === 'accepted';
    if (
      accepted &&
      results.some((result) => result.fileName === doc.fileName)
    ) {
      const current = [...versions.values()].find(
        (item) => item.uri === doc.uri.toString(true)
      );
      assert.ok(current);
      version = current.version;
    }
    return outcome;
  };
  async function accept(
    prefix: string,
    typed: string,
    insert: string,
    decoded?: string
  ) {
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
    if (insert === 'viewBox' || insert === 'linearGradient') {
      const item = options.find((item) => item.insertText === insert);
      assert.ok(item);
      assert.ok(typeof item.insertText === 'string');
      const range = replacementRange(item);
      assert.equal(doc.getText(range), typed);
      if (!acceptCommands) {
        assert.ok(await editor.edit((edit) => edit.replace(range, insert)));
        assert.equal(
          doc.getText(),
          before.slice(0, end - typed.length) + insert + before.slice(end)
        );
        await ready();
      }
    }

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
    const key = active.associations.get(doc.uri.toString(true));
    assert.ok(key);
    const currentRuntime = active.runtimes.get(key);
    assert.ok(currentRuntime?.serverProject);
    const result = currentRuntime.serverProject.templates.current();
    assert.ok(result);
    const binding = result.documents
      .flatMap((item) => item.bindings)
      .find((item) => item.valueRange?.start === end - typed.length);
    assert.ok(binding);
    assert.ok(binding.nameRange && binding.valueRange);
    const {nameRange, valueRange} = binding;
    assert.deepEqual(binding.strings, [decoded], prefix);
    const template = result.documents.find((item) =>
      item.bindings.includes(binding)
    );
    assert.ok(template);
    assert.ok(template.virtualText.includes(insert));
    if (['amount="', 'score="', 'level="'].includes(prefix))
      assert.equal(Number(binding.strings[0]), 1);
    if (['enabled="tr', 'flag="tr'].includes(prefix))
      assert.equal(binding.strings[0] !== null, true);
    assert.ok(
      !result.diagnostics.some(
        (item) =>
          item.source === 'no-incompatible-type-binding' &&
          item.range.start >= nameRange.start &&
          item.range.start < valueRange.end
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
  await accept('svg`<linearGra', 'linearGra', 'linearGradient');
  await accept('edit svg <svg viewB', 'viewB', 'viewBox');
  for (const [value, encoded] of special) {
    const match = value.match(/^[a-z]+/);
    assert.ok(match);
    const typed = match[0];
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
    ['priority <x-card @', '', 'chosen'],
    ['<x-card @abor', 'abor', 'abort'],
  ]) {
    await accept(prefix, typed, name);
  }
  console.log(
    acceptCommands
      ? 'Verified editor suggestion acceptance'
      : 'Skipped focus-dependent suggestion acceptance. Re-run --markup with LIT_TEST_SHOW_WINDOW=1.'
  );
}

async function verifyTyping(
  editor: vscode.TextEditor,
  host: TestHost,
  cursor: vscode.Position,
  card: vscode.Uri
) {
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
  ] as const) {
    await execute('hideSuggestWidget');
    editor.selection = new vscode.Selection(cursor, cursor);
    editor.revealRange(editor.selection);
    await delay(120);
    const release = Promise.withResolvers<void>();
    let pending = false;
    let continuation: AbortSignal | undefined;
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
        await execute<vscode.CompletionList>(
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
        assert.ok(continuation);
        assert.equal(continuation.aborted, false);
        await execute('cursorLeft');
        await until('continuation cancelled', () => continuation?.aborted);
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
  const previous = settings.inspect(key)?.workspaceFolderValue;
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
    const {items} = await execute<vscode.CompletionList>(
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

async function verifyOpeningHandoff(
  editor: vscode.TextEditor,
  host: TestHost,
  cursor: vscode.Position
) {
  const doc = editor.document;
  const before = doc.getText();
  const start = doc.offsetAt(cursor);
  const owner = host.testing.coordinator();
  const continuation = owner.host.output.continuation;
  const show = continuation.show;
  const complete = owner.completion;
  const execute = vscode.commands.executeCommand;
  for (const [prefix, name, pause] of [
    ['bu', 'button'],
    ['x-ca', 'x-card'],
    ['bu', 'button', true],
  ] as [string, string, boolean?][]) {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const shown: number[] = [];
    const targetVersion = doc.version + 1 + prefix.length;
    let pending;
    const insert = async (offset: number, text: string) => {
      assert.ok(
        await editor.edit((edit) => edit.insert(doc.positionAt(offset), text))
      );
      const point = doc.positionAt(offset + text.length);
      editor.selection = new vscode.Selection(point, point);
    };
    editor.selection = new vscode.Selection(cursor, cursor);
    await delay(50);
    try {
      continuation.show = () => {
        shown.push(doc.version);
      };
      owner.completion = async function (uri, version, offset, signal) {
        if (offset === start + 1) {
          entered.resolve();
          await release.promise;
        }
        return complete.call(this, uri, version, offset, signal);
      };
      await insert(start, '<');
      pending = execute<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        doc.uri,
        doc.positionAt(start + 1),
        '<'
      );
      await Promise.race([entered.promise, delay(2500)]);
      assert.ok(
        continuation.pending,
        'opening delimiter did not start a continuation'
      );
      let offset = start + 1;
      for (const letter of prefix) {
        await insert(offset++, letter);
        if (pause && offset === start + 2) {
          await until('intermediate opening suggestion', () =>
            shown.includes(doc.version)
          );
          assert.ok(continuation.ready);
        }
      }

      release.resolve();
      await pending;
      assert.equal(doc.version, targetVersion);
      await until('final opening suggestion', () =>
        shown.includes(targetVersion)
      );
      assert.equal(
        shown.filter((version) => version === targetVersion).length,
        1
      );
      assert.equal(new Set(shown).size, shown.length);
      assert.ok(continuation.ready);
      const {items} = await execute<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        doc.uri,
        doc.positionAt(offset)
      );
      assert.ok(!continuation.ready);
      const item = items.find(
        (item) =>
          completionLabel(item) === name &&
          item.kind === vscode.CompletionItemKind.Class
      );
      assert.equal(item?.insertText, name);
      const range = replacementRange(item);
      assert.equal(doc.getText(range), prefix);
      assert.ok(await editor.edit((edit) => edit.replace(range, name)));
      assert.equal(
        doc.getText(),
        before.slice(0, start) + '<' + name + before.slice(start)
      );
      assert.ok(
        await editor.edit((edit) =>
          edit.delete(
            new vscode.Range(cursor, doc.positionAt(start + 1 + name.length))
          )
        )
      );
      await host.orchestration.idle();
      assert.equal(doc.getText(), before);
      console.log('Verified opening handoff', prefix);
    } finally {
      release.resolve();
      owner.completion = complete;
      continuation.show = show;
      await pending;
    }
  }
}

async function verifyPausedDeletion(
  editor: vscode.TextEditor,
  host: TestHost,
  cursor: vscode.Position
) {
  const doc = editor.document;
  const owner = host.testing.coordinator();
  const key = owner.associations.get(doc.uri.toString(true));
  assert.ok(key);
  const runtime = owner.runtimes.get(key);
  assert.ok(runtime?.serverProject);
  const project = runtime.serverProject;
  const before = doc.getText();
  const point = doc.offsetAt(cursor);
  assert.equal(before[point], '}');
  const revision = runtime.acceptedRevision;
  assert.ok(
    await editor.edit((edit) =>
      edit.delete(new vscode.Range(cursor, doc.positionAt(point + 1)))
    )
  );
  // Stopping while syntax is broken must eventually reconcile on its own.
  await until(
    'paused on broken substitution',
    () => runtime.acceptedRevision > revision
  );
  assert.equal(project.inputs()?.observedTransition?.impact, 'shared');
  assert.equal(await project.sourceText(doc.fileName), doc.getText());
  const broken = runtime.acceptedRevision;
  assert.ok(await editor.edit((edit) => edit.insert(cursor, '}')));
  await until('repaired substitution', () => runtime.acceptedRevision > broken);
  assert.equal(doc.getText(), before);
  assert.equal(await project.sourceText(doc.fileName), before);
  console.log('Verified reconciliation after paused deletion');
}

async function verifyBindingTyping(
  editor: vscode.TextEditor,
  host: TestHost,
  at: At
) {
  const doc = editor.document;
  const before = doc.getText();
  const execute = vscode.commands.executeCommand;
  const owner = host.testing.coordinator();
  for (const [marker, opening, prefix, name] of [
    ['line <x-popover\n  ', '', 'trig', 'trigger'],
    ['auto <x-popover', ' ', 'arr', 'arrow'],
    ['line <x-popover\n  ', '', '?', '?arrow'],
    ['line <x-popover\n  ', '?', 'mod', 'modeless'],
    ['line <x-popover\n  ', '@', 'pos', 'position-updated'],
    ['line <x-popover\n  ', '.', 'op', 'open'],
  ]) {
    const cursor = at(marker);
    const start = doc.offsetAt(cursor);
    await execute('hideSuggestWidget');
    editor.selection = new vscode.Selection(cursor, cursor);
    editor.revealRange(editor.selection);
    await delay(120);
    const release = Promise.withResolvers<void>();
    const completion = owner.completion;
    let pending = false;
    owner.completion = async function (uri, version, offset, signal) {
      if (opening && offset === start + opening.length && !pending) {
        pending = true;
        await release.promise;
      }
      return completion.call(this, uri, version, offset, signal);
    };
    try {
      if (opening) {
        await execute('type', {text: opening});
        await until('automatic binding trigger ' + opening, () => pending);
      }
      for (const text of prefix) await execute('type', {text});
    } finally {
      owner.completion = completion;
      release.resolve();
    }
    await acceptAutomatic(editor, host, before, start, opening + name);
    console.log('Verified automatic binding', opening + prefix);
  }
}

async function acceptAutomatic(
  editor: vscode.TextEditor,
  host: TestHost,
  before: string,
  start: number,
  expected: string
) {
  const {document: doc} = editor;
  await delay(800);
  assert.ok(vscode.window.state.focused, 'Keep the test window focused');
  await vscode.commands.executeCommand('acceptSelectedSuggestion');
  await delay(120);
  assert.equal(
    doc.getText(),
    before.slice(0, start) + expected + before.slice(start),
    'automatic insertion ' + expected
  );
  assert.ok(
    await editor.edit((edit) =>
      edit.delete(
        new vscode.Range(
          doc.positionAt(start),
          doc.positionAt(start + expected.length)
        )
      )
    )
  );
  await host.orchestration.idle();
  assert.equal(doc.getText(), before);
}

async function verifyValueTyping(
  editor: vscode.TextEditor,
  host: TestHost,
  at: At
) {
  const {document: doc} = editor;
  const before = doc.getText();
  const execute = vscode.commands.executeCommand;
  const settings = vscode.workspace.getConfiguration('editor', doc);
  const target = vscode.ConfigurationTarget.WorkspaceFolder;
  const previous = settings.inspect('autoClosingQuotes')?.workspaceFolderValue;
  const trigger = 'assign <x-popover trigger';
  try {
    // Type the delimiters explicitly so the test covers both a lone
    // opening quote and a pair, regardless of the embedded language.
    await settings.update('autoClosingQuotes', 'never', target);
    for (const [marker, keys, moves, prefix, expected] of [
      [trigger, '=', [], '', '="click"'],
      [trigger, '=', ['cursorLeft', 'cursorRight'], '', '="click"'],
      [trigger, '="', [], '', '="click"'],
      [trigger, '="', [], 'cl', '="click"'],
      [trigger, "='", [], 'ho', "='hover'"],
      [trigger, '=""', ['cursorLeft'], 'c', '="click"'],
      ['<slot slot', '=""', ['cursorLeft'], '', '="trigger"'],
      ['</slot><span slot', '=""', ['cursorLeft'], 'tr', '="trigger"'],
    ] as const) {
      const cursor = at(marker);
      const start = doc.offsetAt(cursor);
      await execute('hideSuggestWidget');
      editor.selection = new vscode.Selection(cursor, cursor);
      editor.revealRange(editor.selection);
      await delay(120);
      for (const text of keys) await execute('type', {text});
      assert.equal(
        doc.getText(),
        before.slice(0, start) + keys + before.slice(start)
      );
      if (moves.length) {
        await execute('hideSuggestWidget');
        for (const move of moves) await execute(move);
      }
      for (const text of prefix) await execute('type', {text});
      await acceptAutomatic(editor, host, before, start, expected);
      console.log('Verified automatic value', marker, keys, moves, prefix);
    }
  } finally {
    await settings.update('autoClosingQuotes', previous, target);
  }
}

async function verifyAutomaticRequests(
  editor: vscode.TextEditor,
  host: TestHost,
  at: At
) {
  // The headless host cannot accept a selection. Capture only the command
  // which opens the widget and have the editor request the prepared list.
  const owner = host.testing.coordinator();
  const continuation = owner.host.output.continuation;
  const show = continuation.show;
  const doc = editor.document;
  const before = doc.getText();
  const execute = vscode.commands.executeCommand;
  const settings = vscode.workspace.getConfiguration('editor', doc);
  const target = vscode.ConfigurationTarget.WorkspaceFolder;
  const key = 'suggestOnTriggerCharacters';
  const previous = settings.inspect(key)?.workspaceFolderValue;
  let disabled = false;
  try {
    for (const [marker, opening, prefix, name, skip] of [
      ['line <x-popover\n  ', '', 'tri', 'trigger', 'pending publication'],
      ['line <x-popover\n  ', '@', 'item_', 'item_updated'],
      ['line <x-popover\n  ', '@', 'item.s', 'item.selected'],
      ['line <x-popover\n  ', '', '_item_', '_item_count'],
      ['line <x-popover\n  ', '', 'élé', 'élément'],
      ['line <x-popover\n  ', '', 'trig', 'trigger'],
      ['auto <x-popover', ' ', 'arr', 'arrow'],
      ['line <x-popover\n  ', '?', '', 'arrow'],
      ['line <x-popover\n  ', '?', '', 'arrow', 'requested'],
      ['line <x-popover\n  ', '?', 'mod', 'modeless'],
      ['line <x-popover\n  ', '?', 'arr', 'arrow'],
      ['line <x-popover\n  ', '@', 'pos', 'position-updated'],
      ['line <x-popover\n  ', '.', 'op', 'open'],
      ['body <x-popover> ', '', 'arr', 'arrow', 'unrelated'],
      ['value <x-popover title=" ', '', 'arr', 'arrow', 'unrelated'],
      ['duplicate <x-popover arrow ', '?', 'arr', 'arrow', 'unrelated'],
      ['toggle <x-popover ?arrow=${true} ', '', 'arr', 'arrow', 'unrelated'],
      ['expression <x-popover .open=${ ', '', 'trig', 'trigger', 'unrelated'],
      ['expression <x-popover .open=${ ', '?', '', 'arrow', 'unrelated'],
      ['line <x-popover\n  ', '', 'tri', 'trigger', 'late caret'],
      ['line <x-popover\n  ', '', 'arr', 'arrow', 'moved'],
      ['line <x-popover\n  ', '?', '', 'arrow', 'moved'],
      ['line <x-popover\n  ', '?', '', 'arrow', 'disabled'],
      ['line <x-popover\n  ', '', 'arr', 'arrow', 'disabled'],
    ]) {
      if (skip === 'disabled') {
        disabled = true;
        await settings.update(key, false, target);
        await until(
          'disabled binding triggers',
          () =>
            vscode.workspace.getConfiguration('editor', doc).get(key) === false
        );
      }
      const cursor = at(marker);
      const start = doc.offsetAt(cursor);
      const screen = Promise.withResolvers<void>();
      const shown: number[] = [];
      let targetVersion: number;
      continuation.show = () => {
        shown.push(doc.version);
        if (doc.version === targetVersion) screen.resolve();
      };
      editor.selection = new vscode.Selection(cursor, cursor);
      editor.revealRange(editor.selection);
      await delay(50);
      let offset = start;
      const held = skip === 'pending publication';
      const connection = owner.host.connection;
      const refresh = connection.refreshProject;
      const release = Promise.withResolvers<void>();
      const entered = Promise.withResolvers<boolean>();
      try {
        if (held) {
          connection.refreshProject = async function (...args) {
            entered.resolve(true);
            await release.promise;
            return refresh.apply(this, args);
          };
          assert.ok(
            await editor.edit((edit) =>
              edit.insert(
                doc.positionAt(before.length),
                '\nconst unrelated = 1;'
              )
            )
          );
          assert.equal(
            await Promise.race([entered.promise, delay(2500)]),
            true,
            'pending project refresh'
          );
          const key = owner.associations.get(doc.uri.toString(true));
          assert.ok(key);
          const runtime = owner.runtimes.get(key);
          assert.ok(runtime);
          // Ordinary method and declaration edits retain observation while
          // withholding the old results until the new program is verified.
          assert.equal(runtime.acceptedRun, undefined);
          assert.equal(runtime.pendingEdit?.retainSiblings, false);
        }
        targetVersion =
          doc.version +
          (skip === 'late caret' ? 1 : [...(opening + prefix)].length);
        if (skip === 'late caret') {
          // Simulate VS Code notifying an insertion before its caret update.
          assert.ok(await editor.edit((edit) => edit.insert(cursor, prefix)));
          editor.selection = new vscode.Selection(cursor, cursor);
          await host.orchestration.idle();
          await delay(50);
          offset += prefix.length;
          continuation.track(doc, start, 'attribute', offset);
          await delay(100);
          assert.equal(shown.length, 0);
          const point = doc.positionAt(offset);
          editor.selection = new vscode.Selection(point, point);
        } else {
          for (const text of opening + prefix) {
            assert.ok(
              await editor.edit((edit) =>
                edit.insert(doc.positionAt(offset), text)
              )
            );
            offset++;
            const point = doc.positionAt(offset);
            editor.selection = new vscode.Selection(point, point);
          }
        }
      } finally {
        connection.refreshProject = refresh;
        release.resolve();
      }
      if (skip === 'moved')
        editor.selection = new vscode.Selection(cursor, cursor);
      if (skip === 'requested') {
        // A native request for the delimiter wins the race with the
        // automatic fallback. It must not be followed by another list.
        const {items} = await execute<vscode.CompletionList>(
          'vscode.executeCompletionItemProvider',
          doc.uri,
          doc.positionAt(offset),
          opening
        );
        assert.ok(items.some((item) => item.insertText === name));
        assert.ok(!continuation.pending);
      }
      if (skip && skip !== 'late caret' && !held) {
        await delay(220);
        assert.equal(
          shown.filter((version) => version === targetVersion).length,
          0,
          'unexpected automatic suggestion ' + skip
        );
      } else {
        await Promise.race([screen.promise, delay(2500)]);
        assert.equal(
          shown.filter((version) => version === targetVersion).length,
          1,
          'missing automatic suggestion ' +
            opening +
            prefix +
            ' ' +
            (skip ?? '')
        );
        assert.ok(continuation.ready, 'no current prepared list');
      }
      const {items} = await execute<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        doc.uri,
        doc.positionAt(offset)
      );
      assert.ok(!continuation.ready, 'prepared items were not consumed');
      const item = items.find((entry) => completionLabel(entry) === name);
      if (skip === 'unrelated') {
        assert.equal(item, undefined, 'unexpected binding ' + marker);
        assert.ok(
          await editor.edit((edit) =>
            edit.delete(new vscode.Range(cursor, doc.positionAt(offset)))
          )
        );
        await host.orchestration.idle();
        assert.equal(doc.getText(), before);
        continue;
      }
      assert.equal(item?.insertText, name);
      const range = replacementRange(item);
      assert.equal(doc.getText(range), prefix);
      assert.ok(await editor.edit((edit) => edit.replace(range, name)));
      if (held) {
        const trailing = '\nconst unrelated = 1;';
        assert.ok(doc.getText().endsWith(trailing));
        assert.ok(
          await editor.edit((edit) =>
            edit.delete(
              new vscode.Range(
                doc.positionAt(doc.getText().length - trailing.length),
                doc.positionAt(doc.getText().length)
              )
            )
          )
        );
      }
      const expected = opening + name;
      assert.equal(
        doc.getText(),
        before.slice(0, start) + expected + before.slice(start)
      );
      assert.ok(
        await editor.edit((edit) =>
          edit.delete(
            new vscode.Range(cursor, doc.positionAt(start + expected.length))
          )
        )
      );
      await host.orchestration.idle();
      console.log(
        'Verified binding handoff',
        opening + prefix,
        skip ?? 'automatic'
      );
    }
  } finally {
    continuation.show = show;
    if (disabled) await settings.update(key, previous, target);
  }
}

async function verifySavedValues(
  doc: vscode.TextDocument,
  host: TestHost,
  at: At
) {
  const editor = await vscode.window.showTextDocument(doc, {preview: false});
  const config = vscode.workspace.getConfiguration('ts7LitAnalyzer');
  const target = vscode.ConfigurationTarget.Workspace;
  const previous = config.inspect('analysis.trigger')?.workspaceValue;
  const owner = host.testing.coordinator();
  const continuation = owner.host.output.continuation;
  const show = continuation.show;
  const move = (point: vscode.Position) => {
    editor.selection = new vscode.Selection(point, point);
  };
  const shown: number[] = [];
  try {
    assert.ok(!doc.isDirty);
    await config.update('analysis.trigger', 'onSave', target);
    await until(
      'onSave value suggestions',
      () => host.testing.coordinator().settings.trigger === 'onSave'
    );
    await host.orchestration.idle();
    const projectKey = owner.associations.get(doc.uri.toString(true));
    assert.ok(projectKey);
    const runtime = owner.runtimes.get(projectKey);
    assert.ok(runtime);
    const run = runtime.acceptedRun;
    assert.ok(run);
    continuation.show = () => {
      shown.push(doc.version);
    };
    move(at('level="'));
    await until('saved value list', () => shown.length > 0);
    const items = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      doc.uri,
      at('level="')
    );
    assert.ok(items.items.some((item) => item.insertText === '1'));
    assert.equal(runtime.acceptedRun, run);
    assert.deepEqual(shown, [doc.version]);
    move(at('level'));
    assert.ok(
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(0, 0), '// local edit\n')
      )
    );
    await until('deferred value list', () => runtime.deferred);
    move(at('level="'));
    await delay(110);
    assert.equal(shown.length, 1);
    assert.ok(!continuation.pending);
    assert.ok(
      await editor.edit((edit) => edit.delete(new vscode.Range(0, 0, 1, 0)))
    );
    console.log(
      'Verified saved values without reanalysis and deferred unsaved edits'
    );
  } finally {
    continuation.show = show;
    await config.update('analysis.trigger', previous, target);
    await until(
      'restored onType',
      () => host.testing.coordinator().settings.trigger === 'onType'
    );
    await host.orchestration.idle();
  }
}

async function verifyAutomaticValues(
  editor: vscode.TextEditor,
  host: TestHost,
  at: At
) {
  const {document: doc} = editor;
  const before = doc.getText();
  const continuation = host.testing.coordinator().host.output.continuation;
  const show = continuation.show;
  const request = async (offset: number) =>
    (
      await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        doc.uri,
        doc.positionAt(offset)
      )
    ).items;
  const move = (offset: number) => {
    const point = doc.positionAt(offset);
    editor.selection = new vscode.Selection(point, point);
  };
  const settings = vscode.workspace.getConfiguration('editor', doc);
  const target = vscode.ConfigurationTarget.WorkspaceFolder;
  const key = 'suggestOnTriggerCharacters';
  const original = settings.inspect(key)?.workspaceFolderValue;
  let disabled = false;
  try {
    for (const [marker, keys, name, mode] of [
      ['assign <x-popover trigger', ['='], 'click', 'return'],
      ['boolean <x-popover trigger', ['='], 'hover', 'return'],
      ['number <x-card level', ['=', '""'], '1'],
      ['prefix <x-card rank', ['=', '""'], '1'],
      ['assign <x-popover trigger', ['=', '""'], 'click', 'return'],
      ['assign <x-popover trigger', ['=', '"'], 'click', 'return'],
      ['assign <x-popover trigger', ['=', '"', 'c', 'l'], 'click'],
      ['assign <x-popover trigger', ['=', "'"], 'hover'],
      ['boolean <x-popover trigger', ['=', "'", 'm'], 'manual'],
      ['assign <x-popover trigger', ['=', "''", 'm', 'a'], 'manual'],
      ['children <x-popover>${fn}<slot slot', ['=', '""'], 'trigger'],
      ['<span slot>', ['=', '""', 't', 'r'], 'trigger'],
      ['assign <x-popover trigger', ['=', '""', 'c'], 'click', 'moved'],
      ['assign <x-popover trigger', ['=', '""'], 'manual', 'disabled'],
      ['assign <x-popover trigger', ['=', '"'], 'click', 'disabled'],
    ] as [string, string[], string, string?][]) {
      if (mode === 'disabled') {
        disabled = true;
        await settings.update(key, false, target);
        await until(
          'disabled value triggers',
          () =>
            vscode.workspace.getConfiguration('editor', doc).get(key) === false
        );
      }
      const start = doc.offsetAt(at(marker, marker.endsWith('>') ? -1 : 0));
      let offset = start;
      move(start);
      const shown: [number, number][] = [];
      continuation.show = () => {
        shown.push([doc.version, doc.offsetAt(editor.selection.active)]);
      };
      for (const token of keys) {
        assert.ok(
          await editor.edit((edit) =>
            edit.insert(doc.positionAt(offset), token)
          )
        );
        offset++;
        move(offset);
      }
      if (mode === 'return' || mode === 'moved') {
        move(start - 1);
        await host.orchestration.idle();
        await delay(80);
        assert.equal(
          shown.filter(([v]) => v === doc.version).length,
          0,
          marker + ' moved'
        );
        if (mode === 'return') move(offset);
      }
      const version = doc.version;
      if (mode === 'moved' || mode === 'disabled') {
        await delay(120);
        assert.equal(shown.filter(([v]) => v === version).length, 0, mode);
      } else {
        await until('automatic value ' + marker + ' ' + keys, () =>
          shown.some(([v]) => v === version)
        );
        assert.deepEqual(
          shown.filter(([v]) => v === version),
          [[version, offset]],
          marker
        );
        assert.ok(continuation.ready);
      }
      const items = await request(offset);
      assert.ok(!continuation.ready);
      const slot = name === 'trigger';
      const matches = items.filter(
        (i) =>
          i.label === name &&
          i.kind ===
            (slot
              ? vscode.CompletionItemKind.Value
              : vscode.CompletionItemKind.EnumMember)
      );
      assert.equal(matches.length, 1, marker + ' ' + keys);
      const [item] = matches;
      const span = replacementRange(item);
      assert.equal(doc.getText(span), keys.slice(2).join(''));
      assert.equal(
        item.insertText,
        keys.length === 1
          ? '"' + name + '"'
          : keys[1].length === 1
            ? name + keys[1]
            : name
      );
      const inserted = item.insertText;
      assert.ok(typeof inserted === 'string');
      assert.ok(await editor.edit((edit) => edit.replace(span, inserted)));
      move(start + 2 + name.length);
      const quote = keys[1]?.[0] ?? '"';
      const expected = '=' + quote + name + quote;
      assert.equal(
        doc.getText(),
        before.slice(0, start) + expected + before.slice(start)
      );
      await host.orchestration.idle();
      await delay(65);
      assert.equal(
        shown.filter(([v]) => v === doc.version).length,
        0,
        'accepted item reopened the list'
      );
      assert.ok(
        await editor.edit((edit) =>
          edit.delete(
            new vscode.Range(
              doc.positionAt(start),
              doc.positionAt(start + expected.length)
            )
          )
        )
      );
      await host.orchestration.idle();
      assert.equal(doc.getText(), before);
    }
    console.log(
      'Verified quoted values, empty assignments, direct slots, caret return and cancellation'
    );
  } finally {
    continuation.show = show;
    if (disabled) await settings.update(key, original, target);
  }
}
