import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as vscode from 'vscode';
import {until} from '../../packages/vscode-extension/e2e/providers.js';

/** In a disposable workspace the editor can be active before its recursive watcher starts. */
export async function waitForWorkspaceWatcher(directory?: string) {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  const name = '.lit-watcher-' + randomUUID() + '.probe';
  const file = join(directory ?? folder.uri.fsPath, name);
  // A string glob uses the workspace watcher. A direct Node write requires
  // real OS delivery and leaves the component under test untouched.
  const watcher = vscode.workspace.createFileSystemWatcher('**/' + name);
  let observed = false;
  const ready = () => {
    observed = true;
  };
  watcher.onDidCreate(ready);
  watcher.onDidChange(ready);
  try {
    let version = 0;
    await until('VS Code workspace file events', async () => {
      if (!observed) await writeFile(file, String(++version));
      return observed;
    });
  } finally {
    watcher.dispose();
    await rm(file, {force: true});
  }
}
