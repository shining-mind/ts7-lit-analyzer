import assert from 'node:assert/strict';
import {realpath} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import * as vscode from 'vscode';

async function until<T>(
  label: string,
  read: () => T | Promise<T>
): Promise<NonNullable<T>> {
  const end = Date.now() + 15000;
  do {
    const value = await read();
    if (value) return value;
    await delay(80);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for installed extension ' + label);
}

async function verifySyntax(root: string, extensions: string[]) {
  const source = [
    'const vector = lit.svg`<linearGradient gradientUnits="userSpaceOnUse"><stop offset="${model.alpha}"/></linearGradient>`;',
    'const glyph = html`<svg viewBox="0 0 2 2"><path d="${model.curve}"/>${items.map(i => svg`<circle cx=${i.center}/>`)}<rect/></svg>`;',
    'const drawing = html`<svg height=${model.size}>',
    '  ${svg`<path',
    '    d="M1 1L4 4"',
    '    stroke-opacity=${model.strokeOpacity}',
    '  ></path>`}',
    '  <polygon/>',
    '</svg>`;',
    'const htmlView = lit.html`<article title="${model.label}">',
    '<style>.card { color: ${model.tint}; }</style>',
    '${when(model.visible, () => html`',
    '  ${format("html`<hidden-tag>`", raw`<ignored-tag>`)}',
    '  <picture-box alt="${model.caption}" .src=${image(model.url, {mask: true})}',
    '    width="400"></picture-box>',
    '  ${items.map(item => lit.html`<strong>${item.text}</strong>`)}',
    '`)}<summary></summary>',
    '${choose({name: "}"})}</article>`;',
    'const sheet = css`.icon { background: ${model.fill}; }`;',
    'const plain = `<aside>`; const other = raw`<footer>`;',
    '// html`<section>`',
    'const after = true;',
  ].join('\n');
  for (const ext of extensions) {
    const file = vscode.Uri.file(join(root, 'syntax.' + ext));
    await vscode.workspace.fs.writeFile(file, Buffer.from(source));
    const tokens = await vscode.commands.executeCommand<
      {c: string; t: string}[]
    >('_workbench.captureSyntaxTokens', file);
    const scopes = (word: string) =>
      tokens.find((token) => token.c.includes(word))?.t ?? '';
    assert.match(scopes('article'), /entity.name.tag/, JSON.stringify(tokens));
    for (const word of [
      'linearGradient',
      'stop',
      'path',
      'circle',
      'rect',
      'polygon',
    ]) {
      assert.match(
        scopes(word),
        /entity.name.tag/,
        ext + ' ' + word + ' ' + scopes(word)
      );
      assert.doesNotMatch(scopes(word), /\binvalid\./);
    }

    const fragmentPaths = tokens.filter(
      ({c, t}) => c === 'path' && t.includes('meta.embedded.block.svg.lit')
    );
    assert.equal(fragmentPaths.length, 2, ext + ' opening and closing path');
    for (const {t} of fragmentPaths) {
      assert.match(t, /entity\.name\.tag/);
      assert.doesNotMatch(t, /\binvalid\./);
    }

    assert.doesNotMatch(scopes('polygon'), /meta\.embedded\.block\.svg\.lit/);
    assert.match(
      scopes('strokeOpacity'),
      /meta\.template\.expression\..*meta\.template\.expression\./
    );
    for (const word of ['gradientUnits', 'viewBox', 'cx', 'stroke-opacity']) {
      assert.match(
        scopes(word),
        /attribute-name/,
        ext + ' ' + word + ' ' + scopes(word)
      );
    }

    assert.match(scopes('linearGradient'), /meta\.embedded\.block\.svg\.lit/);
    assert.match(scopes('title'), /attribute-name/);
    for (const word of ['picture-box', 'strong', 'summary']) {
      assert.match(scopes(word), /entity.name.tag/, ext + ': ' + scopes(word));
    }
    assert.match(scopes('width'), /attribute-name/);
    for (const word of ['hidden-tag', 'ignored-tag']) {
      assert.match(scopes(word), /string\./);
      assert.doesNotMatch(scopes(word), /entity.name.tag/);
    }
    for (const word of ['caption', 'image', 'mask', 'text']) {
      assert.match(
        scopes(word),
        /meta\.template\.expression\..*meta\.template\.expression\./,
        ext + ': ' + scopes(word)
      );
    }
    for (const word of ['color', 'background']) {
      assert.match(scopes(word), /property-name.*css/);
    }
    assert.match(scopes('icon'), /selector.*css/);
    for (const word of [
      'label',
      'choose',
      'tint',
      'fill',
      'alpha',
      'curve',
      'center',
    ]) {
      assert.match(scopes(word), /meta.template.expression\./);
    }
    for (const word of ['aside', 'footer', 'section', 'after']) {
      assert.ok(scopes(word));
      assert.doesNotMatch(scopes(word), /\.lit\b/);
    }
  }
}

async function verifyExpressions(workspace: vscode.Uri) {
  const uri = vscode.Uri.joinPath(workspace, 'src/expressions.ts');
  const source = [
    "import {html,css,svg} from 'lit';",
    "const model = {title: 'text'};",
    'model.title;',
    'svg`<circle id=${model.title} cx="1"/>`;',
    'html`<svg viewBox="0 0 1 1"><path id=${model.title}/></svg>`;',
    'html`<div class="card"></div>`;',
    '/**',
    ' * @attr {string} [tone=red] - Color',
    ' * @fires {CustomEvent<void>} reset - Reset',
    ' */',
    'class PackedElement extends HTMLElement {',
    ' static properties={mode:{attribute:"draggable",type:String}};',
    ' declare mode:"freeze"|"move";',
    '}',
    'customElements.define("packed-element",PackedElement);',
    'html`<button type="submit"></button><packed-element draggable="move"></packed-element>`;',
    'html`<packed-element tone="blue" @reset=${() => {}}></packed-element>`;',
    'html`<article title="${model.title}"></article>`;',
    'css`div { color: ${model.title}; }`;',
  ].join('\n');
  await vscode.workspace.fs.writeFile(uri, Buffer.from(source));
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, {preview: false});
  await until('offline native documentation', async () => {
    const result = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      document.positionAt(source.indexOf('class') + 1)
    );
    return result.some((item) =>
      item.contents.some(
        (value) =>
          typeof value !== 'string' &&
          value.value.includes('(attribute) class: string') &&
          value.value.includes('classes')
      )
    );
  });
  const svgHover = await vscode.commands.executeCommand<vscode.Hover[]>(
    'vscode.executeHoverProvider',
    uri,
    document.positionAt(source.indexOf('<circle') + 2)
  );
  assert.ok(
    svgHover.some((item) =>
      item.contents.some(
        (value) =>
          typeof value !== 'string' && value.value.includes('SVGCircleElement')
      )
    )
  );

  for (const [needle, name, tag] of [
    ['tone="blue"', 'tone', '@attr'],
    ['@reset=', 'reset', '@fires'],
  ] as const) {
    const links = await vscode.commands.executeCommand<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      uri,
      document.positionAt(source.indexOf(needle) + 2)
    );
    assert.ok(
      links.some(
        (link) =>
          link.targetUri?.toString() === uri.toString() &&
          link.originSelectionRange &&
          document.getText(link.originSelectionRange) === name &&
          link.targetSelectionRange &&
          document.getText(link.targetSelectionRange) === name &&
          document.getText(link.targetRange).startsWith(tag)
      ),
      name
    );
  }
  const tag = await vscode.commands.executeCommand<vscode.Hover[]>(
    'vscode.executeHoverProvider',
    uri,
    document.positionAt(source.indexOf('<button') + 2)
  );
  assert.ok(
    tag.some((result) => {
      if (
        !result.range ||
        document.offsetAt(result.range.start) !==
          source.indexOf('<button') + 1 ||
        document.getText(result.range) !== 'button'
      ) {
        return false;
      }

      return result.contents.some((value) => {
        if (typeof value === 'string') {
          return false;
        }

        const text = value.value.replaceAll('&nbsp;', ' ');
        return (
          text.includes('(tag) button') &&
          text.includes(
            'The button element represents a button labeled by its contents.'
          )
        );
      });
    })
  );
  for (const [prefix, expected] of [
    ['type="su', ['button', 'reset', 'submit']],
    ['draggable="mo', ['freeze', 'move']],
  ] as const) {
    const choices = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      document.positionAt(source.indexOf(prefix) + prefix.length)
    );
    assert.deepEqual(
      choices.items
        .filter((item) => item.kind === vscode.CompletionItemKind.EnumMember)
        .map((item) => item.label)
        .sort(),
      expected
    );
  }
  for (const match of source.matchAll(/model\.title/g)) {
    const cursor = document.positionAt(match.index + 6);
    await until('TypeScript expression completion', async () => {
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        uri,
        cursor
      );
      return list.items.some(
        (item) =>
          item.label === 'title' ||
          (typeof item.label === 'object' && item.label.label === 'title')
      );
    });
    const position = cursor.translate(0, 1);
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      position
    );
    assert.ok(
      hovers.some((hover) =>
        hover.contents.some(
          (value) =>
            typeof value !== 'string' && value.value.includes('title: string')
        )
      )
    );
    const links = await vscode.commands.executeCommand<
      (vscode.Location | vscode.LocationLink)[]
    >('vscode.executeDefinitionProvider', uri, position);
    assert.ok(
      links.some(
        (link) =>
          ('targetUri' in link ? link.targetRange : link.range).start.line === 1
      )
    );
  }
}

async function verifyMetadata(workspace: vscode.Uri) {
  const uri = vscode.Uri.joinPath(workspace, 'src/metadata.ts');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  const execute = vscode.commands.executeCommand;
  await until(
    'declaration-backed problems',
    () =>
      vscode.languages
        .getDiagnostics(uri)
        .filter(
          (d) =>
            d.source === 'ts7-lit-analyzer' &&
            doc.getText(d.range) === 'variant'
        ).length === 4
  );
  const kit = await realpath(
    join(workspace.fsPath, 'node_modules/metadata-kit')
  );
  for (const [name, path, identifier, full] of [
    ['x-direct', 'dist/cards.d.ts', 'Direct', /^export declare class Direct/],
    [
      'reset',
      'src/base.ts',
      'reset',
      /^@fires \{CustomEvent<void>\} reset - Reset event\.\n \* $/,
    ],
  ] as const) {
    const at = doc.positionAt(doc.getText().indexOf(name) + 1);
    const links = await execute<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      uri,
      at
    );
    assert.equal(links.length, 1);
    const link = links[0]!;
    assert.equal(link.targetUri.fsPath, join(kit, path));
    const target = await vscode.workspace.openTextDocument(link.targetUri);
    assert.ok(link.originSelectionRange);
    assert.equal(doc.getText(link.originSelectionRange), name);
    assert.equal(target.getText(link.targetSelectionRange), identifier);
    assert.match(target.getText(link.targetRange), full);
    assert.ok(link.targetRange.contains(link.targetSelectionRange!));
  }
  for (const [marker, included, excluded] of [
    ['x-direct tr>', ['trigger', 'arrow'], []],
    ['x-direct arr>', ['arrow'], []],
    ['x-direct ?>', ['arrow', 'modeless'], ['trigger']],
    ['arrow ?>', ['modeless'], ['arrow']],
    ['?arrow=${true} ?m>', ['modeless'], ['arrow']],
    ['x-direct @>', ['show', 'position-updated', 'reset', 'abort'], []],
  ] as const) {
    const start = doc.getText().indexOf(marker);
    assert.ok(start >= 0);
    const list = await execute<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      doc.positionAt(start + marker.length - 1)
    );
    for (const name of included) {
      const items = list.items.filter(
        (item) =>
          (typeof item.label === 'string' ? item.label : item.label.label) ===
          name
      );
      assert.equal(items.length, 1, marker + ' ' + name);
      if (marker === 'x-direct @>' && name !== 'abort') {
        const custom = items[0]!;
        assert.ok(typeof custom.label === 'object');
        assert.equal(custom.label.description, 'x-direct · CustomEvent<void>');
        assert.equal(custom.insertText, name);
        const dom = list.items.find((item) => item.label === 'abort');
        assert.ok(dom?.sortText && items[0]!.sortText! < dom.sortText);
      }
    }
    for (const name of excluded) {
      assert.ok(!list.items.some((item) => item.label === name));
    }
  }
  for (const tag of ['x-direct', 'x-mixed', 'x-reexport']) {
    const start = doc.getText().indexOf('<' + tag + ' ');
    const at = doc.positionAt(doc.getText().indexOf('appearance=', start) + 1);
    const [link] = await execute<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      uri,
      at
    );
    assert.equal(link?.targetUri.fsPath, join(kit, 'src/base.ts'));
    assert.ok(link.originSelectionRange);
    assert.equal(doc.getText(link.originSelectionRange), 'appearance');
    const target = await vscode.workspace.openTextDocument(link.targetUri);
    assert.equal(target.getText(link.targetSelectionRange), 'variant');
    assert.match(
      target.getText(link.targetRange),
      /^@property.*variant:.*wide.*;$/
    );
    const hover = await execute<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      at
    );
    assert.ok(
      hover.some((h) =>
        h.contents.some(
          (c) =>
            typeof c !== 'string' &&
            c.value.includes('appearance:') &&
            c.value.includes('compact')
        )
      )
    );
    const position = doc.positionAt(doc.getText().indexOf(' app>', start) + 4);
    const list = await execute<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      position
    );
    assert.equal(list.items.filter((i) => i.label === 'appearance').length, 1);
    assert.ok(
      !list.items.some(
        (i) => i.label === 'hiddenvalue' || i.label === 'pending'
      )
    );
  }
}

async function verifyThumbnail(workspace: vscode.Uri) {
  const uri = vscode.Uri.joinPath(workspace, 'src/thumbnail.ts');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  const width = doc.getText().indexOf('width="400"');
  assert.ok(width >= 0);
  const item = await until('readonly attribute on a nested image', async () => {
    const result = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      doc.positionAt(width + 2)
    );
    return result.items.find((candidate) => candidate.label === 'width');
  });
  const range =
    item.range instanceof vscode.Range ? item.range : item.range?.replacing;
  assert.ok(range);
  assert.equal(doc.getText(range), 'width');
  assert.equal(item.insertText, 'width');
}

async function verifyButton(workspace: vscode.Uri) {
  const uri = vscode.Uri.joinPath(workspace, 'src/button.ts');
  const doc = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(doc, {preview: false});
  const text = doc.getText();
  const execute = vscode.commands.executeCommand;
  const items = async (needle: string) => {
    const start = text.indexOf(needle);
    assert.ok(start >= 0);
    const list = await execute<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      uri,
      doc.positionAt(start + needle.length - 1)
    );
    return list.items;
  };
  await until('inherited attributes', async () => {
    const labels = (await items('<x-button >')).map((i) => i.label);
    return (
      ['disabled', 'appearance', 'rounding'].every((name) =>
        labels.includes(name)
      ) &&
      !labels.includes('plain') &&
      !labels.includes('context')
    );
  });
  const configured = await until('configured rule override', () =>
    vscode.languages
      .getDiagnostics(uri)
      .find(
        (d) =>
          d.source === 'ts7-lit-analyzer' &&
          d.code === 'no-unknown-tag-name' &&
          doc.getText(d.range) === 'x-not-installed'
      )
  );
  assert.equal(configured.severity, vscode.DiagnosticSeverity.Error);
  const choices = (await items('appearance=""')).filter(
    (i) => i.kind === vscode.CompletionItemKind.EnumMember
  );
  assert.equal(choices.length, 14);
  assert.ok(
    choices.some((i) => i.label === 'outline' && i.insertText === 'outline')
  );
  for (const name of ['.appearance', 'appearance="outline"']) {
    const pos = doc.positionAt(text.indexOf(name) + 2);
    const hover = await execute<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      pos
    );
    assert.ok(
      hover.some((h) =>
        h.contents.some(
          (c) =>
            typeof c !== 'string' &&
            c.value.includes('Appearance | undefined') &&
            c.value.includes('type Appearance =') &&
            c.value.includes('\n  | ') &&
            c.value.match(/"[^"]+"/g)?.length === 14
        )
      )
    );
    const links = await execute<vscode.DefinitionLink[]>(
      'vscode.executeDefinitionProvider',
      uri,
      pos
    );
    assert.equal(links.length, 1);
    assert.equal(
      links[0]!.targetUri.fsPath,
      await realpath(
        join(workspace.fsPath, 'node_modules/@demo/buttons/dist/base/base.d.ts')
      )
    );
  }
}

async function verifyStylesheets(workspace: vscode.Uri) {
  for (const language of ['css', 'scss']) {
    const file = vscode.Uri.joinPath(workspace, 'src', 'first.' + language);
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc, {preview: false});
    const text = doc.getText();
    const completion = async (after: string, label: string) => {
      const cursor = doc.positionAt(text.indexOf(after) + after.length);
      const result =
        await vscode.commands.executeCommand<vscode.CompletionList>(
          'vscode.executeCompletionItemProvider',
          doc.uri,
          cursor
        );
      return result.items.find(
        (item) =>
          (typeof item.label === 'string' ? item.label : item.label.label) ===
          label
      );
    };
    const finding = await until('standalone ' + language, () =>
      vscode.languages
        .getDiagnostics(doc.uri)
        .find(
          (item) =>
            item.source === 'ts7-lit-analyzer' &&
            item.code === 'no-undocumented-css-part'
        )
    );
    assert.equal(doc.getText(finding.range), 'missing');
    assert.equal(finding.severity, vscode.DiagnosticSeverity.Warning);
    const item = await completion('::part(he', 'heading');
    assert.ok(item?.range instanceof vscode.Range);
    assert.equal(doc.getText(item.range), 'he');
    assert.ok(await completion('backg', 'background'));
    assert.ok(
      !vscode.workspace.textDocuments.some(
        (document) =>
          document.languageId === 'typescript' &&
          !document.isClosed &&
          document.uri.scheme === 'file'
      )
    );
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  }
}

async function verify() {
  const root = dirname(import.meta.dirname);
  const workspace = vscode.workspace.workspaceFolders![0]!.uri;
  const extension = vscode.extensions.getExtension(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  assert.equal(vscode.version, '1.140.0');
  assert.ok(extension && native);
  assert.equal(native.packageJSON.version, '1.0.2');
  for (const item of [extension, native]) {
    assert.equal(
      dirname(await realpath(item.extensionPath)),
      await realpath(join(root, 'extensions'))
    );
  }
  assert.ok(extension.packageJSON.extensionDependencies.includes(native.id));
  const events: TypeScriptSDK[] = [];
  const subscription = (await native.activate()).onLanguageServerInitialized(
    (sdk) => events.push(sdk)
  );
  try {
    if (process.env.LIT_SYNTAX_ONLY === '1') {
      await verifySyntax(root, ['ts', 'tsx', 'js', 'jsx']);
      const sdk = await until('bundled SDK', () => events.at(-1));
      assert.equal(sdk.version, '7.0.2');
      return;
    }
    await verifyStylesheets(workspace);
    const name = 'src/incompatible-type-binding.ts';
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.joinPath(workspace, name)
    );
    const editor = await vscode.window.showTextDocument(document, {
      preview: false,
    });
    const host = await extension.activate();
    assert.ok(extension.isActive);
    assert.ok(!('testing' in host));
    const sdk = await until('active SDK', () => events.at(-1));
    assert.equal(sdk.version, '7.1.0-beta');
    assert.ok(sdk.isCurrent() && sdk.packageJsonPath);
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(root, 'sdk/node_modules/typescript/package.json'))
    );
    await verifySyntax(root, ['ts']);
    const findings = () =>
      vscode.languages
        .getDiagnostics(document.uri)
        .filter((d) => d.source === 'ts7-lit-analyzer');
    const diagnostic = await until('diagnostic', () => findings()[0]);
    assert.equal(findings().length, 1);
    assert.equal(diagnostic.code, 'no-incompatible-type-binding');
    assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
    const {start, end} = diagnostic.range;
    assert.deepEqual(
      [start.line, start.character, end.line, end.character],
      [5, 3, 5, 8]
    );
    assert.equal(document.getText(diagnostic.range), 'count');
    assert.equal(
      diagnostic.message,
      `Type '"bad"' is not assignable to 'number'.`
    );

    const execute = vscode.commands.executeCommand;
    const hovers = await execute<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document.uri,
      start
    );
    assert.ok(
      hovers.some(
        (h) =>
          h.range?.isEqual(diagnostic.range) &&
          h.contents.some(
            (c) => typeof c !== 'string' && c.value.includes('count: number')
          )
      )
    );
    const links = await execute<vscode.LocationLink[]>(
      'vscode.executeDefinitionProvider',
      document.uri,
      start
    );
    const target = vscode.Uri.joinPath(workspace, 'src/counter-element.ts');
    assert.ok(
      links.some(
        (link) =>
          link.targetUri?.fsPath === target.fsPath &&
          link.targetRange.start.line === 1
      )
    );

    const bad = document.getText().indexOf("'bad'");
    assert.ok(bad >= 0);
    assert.ok(
      await editor.edit((edit) =>
        edit.replace(
          new vscode.Range(
            document.positionAt(bad),
            document.positionAt(bad + 5)
          ),
          '2'
        )
      )
    );
    await until('corrected binding', async () => {
      await host.orchestration.idle();
      return (
        findings().length === 0 &&
        (
          await execute<vscode.Hover[]>(
            'vscode.executeHoverProvider',
            document.uri,
            start
          )
        ).some((h) => h.range?.isEqual(diagnostic.range))
      );
    });
    assert.ok(
      await editor.edit((edit) => edit.replace(diagnostic.range, 'co'))
    );
    const position = start.translate(0, 2);
    const item = await until('completion', async () => {
      const list = await execute<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        document.uri,
        position
      );
      return list.items.find((i) => i.label === 'count');
    });
    const range =
      item.range instanceof vscode.Range ? item.range : item.range?.replacing;
    assert.ok(range);
    assert.equal(document.getText(range), 'co');
    await verifyExpressions(workspace);
    await verifyMetadata(workspace);
    const {verifyActions}: typeof import('../helpers/verify-actions.js') =
      await import(join(import.meta.dirname, 'verify-actions.ts'));
    await verifyActions(vscode.Uri.joinPath(workspace, 'src'), until);
    await verifyThumbnail(workspace);
    await verifyButton(workspace);
    console.log(
      'Installed VSIX passed SDK, diagnostic, hover, definition, correction and completion',
      extension.extensionPath
    );
  } finally {
    subscription.dispose();
  }
}

export async function run() {
  const controller = new AbortController();
  try {
    await Promise.race([
      verify(),
      delay(50000, undefined, {signal: controller.signal}).then(() => {
        throw new Error('Installed VSIX timed out');
      }),
    ]);
  } finally {
    controller.abort();
  }
}
