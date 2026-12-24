import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import * as vscode from 'vscode';

/** In a disposable workspace the editor can be active before its recursive watcher starts. */
export async function waitForWorkspaceWatcher(directory?: string) {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  const name = '.lit-watcher-' + randomUUID() + '.probe';
  const file = join(directory ?? folder.uri.fsPath, name);
  // A string glob uses the workspace watcher. A direct Node write requires
  // real OS delivery and leaves the component under test untouched.
  const watcher = vscode.workspace.createFileSystemWatcher('**/' + name);
  const observed = Promise.withResolvers<boolean>();
  const ready = () => observed.resolve(true);
  watcher.onDidCreate(ready);
  watcher.onDidChange(ready);
  try {
    // Let the watcher flush a single event before issuing another probe.
    // Hidden windows can start recursive watching well after activation.
    const deadline = performance.now() + 30_000;
    let version = 0;
    do {
      await writeFile(file, String(++version));
      if (await Promise.race([observed.promise, delay(250, false)])) {
        return;
      }
    } while (performance.now() < deadline);
    throw new Error('Timed out waiting for VS Code workspace file events');
  } finally {
    watcher.dispose();
    await rm(file, {force: true});
  }
}
