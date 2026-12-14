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
