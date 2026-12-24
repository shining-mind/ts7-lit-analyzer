import assert from 'node:assert/strict';
import {vi} from 'vitest';
import * as vscode from 'vscode';

export async function restoreFile(uri: vscode.Uri, original: string) {
  // Closing an unsaved overlay can leave the file unchanged. Rewriting it
  // would deliver a spurious disk event to the next test's coordinator.
  const bytes = Buffer.from(original);
  if (!bytes.equals(await vscode.workspace.fs.readFile(uri))) {
    await vscode.workspace.fs.writeFile(uri, bytes);
  }
  const document = await vscode.workspace.openTextDocument(uri);
  await vi.waitFor(
    () => {
      assert.equal(document.getText(), original, uri.fsPath);
      assert.equal(document.isDirty, false, uri.fsPath);
    },
    {timeout: 5000, interval: 20}
  );
}
