import assert from 'node:assert/strict';
import {readFile, realpath} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';

// Only subscribe after the first validated result. Activating the language
// server before the timer would change the startup comparison.
export async function activeSDK(mode) {
  const native = vscode.extensions.getExtension(
    'typescriptteam.native-preview'
  );
  const legacy = vscode.extensions.getExtension('runem.lit-plugin');
  const candidate = vscode.extensions.getExtension(
    'ts7-lit-analyzer.ts7-lit-extension'
  );
  if (mode === 'legacy') {
    assert.ok(legacy);
    assert.equal(native, undefined);
    assert.equal(candidate, undefined);
    return () => undefined;
  }
  assert.equal(legacy, undefined);
  assert.equal(!!candidate, mode === 'ts7');
  assert.ok(native?.isActive);
  const pkg = join(
    vscode.workspace.workspaceFolders[0].uri.fsPath,
    'node_modules/typescript/package.json'
  );
  const expected = JSON.parse(await readFile(pkg, 'utf8'));
  const ready = Promise.withResolvers();
  const subscription = native.exports.onLanguageServerInitialized((sdk) =>
    ready.resolve(sdk)
  );
  const timeout = setTimeout(
    () => ready.reject(new Error('No current TypeScript SDK')),
    5000
  );
  try {
    const sdk = await ready.promise;
    assert.ok(sdk.isCurrent());
    assert.equal(sdk.version, expected.version);
    assert.equal(await realpath(sdk.packageJsonPath), await realpath(pkg));
    return () => {
      assert.ok(sdk.isCurrent(), 'The active SDK changed during measurement');
      return sdk.version;
    };
  } finally {
    subscription.dispose();
    clearTimeout(timeout);
  }
}
