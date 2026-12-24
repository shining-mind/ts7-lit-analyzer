import assert from 'node:assert/strict';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {ExtensionAPI, TypeScriptSDK} from 'typescript/vscode';
import * as vscode from 'vscode';

async function until<T>(
  label: string,
  read: () => T | Promise<T>
): Promise<NonNullable<T>> {
  const deadline = Date.now() + 30000;
  do {
    const value = await read();
    if (value) return value as NonNullable<T>;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${label}`);
}

export async function run() {
  const workspace = process.env.REFERENCE_WORKSPACE;
  assert.ok(workspace);
  // Let opening the consumer activate the extensions just as it does on F5.
  await verifyReference(workspace);
  const native = vscode.extensions.getExtension<ExtensionAPI>(
    'TypeScriptTeam.native-preview'
  );
  assert.ok(native?.isActive);
  assert.equal(native.packageJSON.version, '1.0.2');
  let current: TypeScriptSDK | undefined;
  const subscription = native.exports.onLanguageServerInitialized((sdk) => {
    current = sdk;
  });
  try {
    const sdk = await until('active reference SDK', () => current);
    assert.ok(sdk.isCurrent() && sdk.packageJsonPath);
    assert.equal(sdk.version, '7.1.0-beta');
    assert.equal(
      await realpath(sdk.packageJsonPath),
      await realpath(join(workspace, 'node_modules/typescript/package.json'))
    );
  } finally {
    subscription.dispose();
  }
}

async function verifyReference(workspace: string) {
  const source = vscode.Uri.file(
    join(workspace, 'apps/references/src/main.ts')
  );
  const document = await vscode.workspace.openTextDocument(source);
  const original = document.getText();
  await vscode.window.showTextDocument(document);
  const attribute = original.indexOf('action-label=');
  assert.notEqual(attribute, -1);
  const edit = new vscode.WorkspaceEdit();
  edit.delete(
    source,
    new vscode.Range(
      document.positionAt(attribute + 'action-'.length),
      document.positionAt(attribute + 'action-label="Choose"'.length)
    )
  );
  assert.equal(await vscode.workspace.applyEdit(edit), true);
  assert.equal(document.isDirty, true);
  const commands = vscode.commands;
  const completionPosition = document.positionAt(attribute + 'action-'.length);
  let candidates: string[] | undefined;
  try {
    await until('inherited action-label completion', async () => {
      const list = await commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        source,
        completionPosition
      );
      candidates = list?.items.map((item) =>
        typeof item.label === 'string' ? item.label : item.label.label
      );
      return list?.items.find(
        (item) =>
          (typeof item.label === 'string' ? item.label : item.label.label) ===
          'action-label'
      );
    });
  } catch (error) {
    console.log('Completion candidates:', JSON.stringify(candidates));
    console.log(
      'Extension:',
      vscode.extensions.getExtension('ts7-lit-analyzer.ts7-lit-extension')
        ?.isActive
    );
    console.log(
      'Diagnostics:',
      JSON.stringify(vscode.languages.getDiagnostics(source))
    );
    throw error;
  }
  if (process.env.REFERENCE_CONSTANT_OPTIONS) {
    // The inline alias above proves that the component and the provider are ready.
    assert.ok(
      candidates?.includes('action-disabled'),
      'Missing inherited action-disabled completion'
    );
  }
  const finish = new vscode.WorkspaceEdit();
  finish.insert(source, completionPosition, 'label="Choose" ');
  assert.equal(await vscode.workspace.applyEdit(finish), true);
  const text = document.getText();
  const position = document.positionAt(attribute + 3);
  await until('inherited action-label hover', async () => {
    const hovers = await commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      source,
      position
    );
    return hovers?.find((hover) =>
      hover.contents.some((content) =>
        String(typeof content === 'string' ? content : content.value).includes(
          'label'
        )
      )
    );
  });
  const symbolOffset = document.getText().indexOf('Action');
  assert.notEqual(symbolOffset, -1);
  const referencePosition = document.positionAt(symbolOffset + 2);
  async function checkDefinition(
    origin: vscode.Position,
    path: string,
    name: string
  ) {
    const expected = await realpath(join(workspace, 'packages/ui/src', path));
    await until('mapped declaration for ' + name, async () => {
      const definitions = await commands.executeCommand<
        (vscode.Location | vscode.LocationLink)[]
      >('vscode.executeDefinitionProvider', source, origin);
      for (const definition of definitions ?? []) {
        const target =
          definition instanceof vscode.Location
            ? definition.uri
            : definition.targetUri;
        if (
          target?.scheme !== 'file' ||
          (await realpath(target.fsPath).catch(() => '')) !== expected
        )
          continue;
        const file = await vscode.workspace.openTextDocument(target);
        const selection =
          definition instanceof vscode.Location
            ? definition.range
            : definition.targetSelectionRange;
        if (selection && file.getText(selection) === name) return definition;
      }
      return undefined;
    });
  }
  await checkDefinition(
    position,
    'abstract/action-base/action-base.ts',
    'label'
  );
  await checkDefinition(
    referencePosition,
    'components/shop-action/shop-action.ts',
    'ShopAction'
  );
  assert.equal(document.getText(), text);
  assert.equal(document.isDirty, true);
  console.log(
    'Verified inherited completion, hover and mapped navigation in the reference workspace'
  );
}
