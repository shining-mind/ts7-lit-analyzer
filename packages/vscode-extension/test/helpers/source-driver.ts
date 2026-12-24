import assert from 'node:assert/strict';
import {tsImport} from 'tsx/esm/api';

// Electron starts a new process. Only resolve test imports through tsx.
// Installed artifacts and the extension retain VS Code's native loader.
export async function run() {
  const path = process.env.LIT_TEST_DRIVER;
  assert.ok(path, 'Missing extension test driver');
  const driver: {run(): Promise<void>} = await tsImport(path, import.meta.url);
  await driver.run();
}
