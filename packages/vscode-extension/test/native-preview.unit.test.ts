import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'vitest';
import {
  extensionRoot,
  nativePreview,
  testHost,
} from './helpers/native-preview.js';

test('editor tests preserve the isolated profile in background and visible launches', () => {
  const executable = '/test/Visual Studio Code.app/Contents/MacOS/Code';
  const launchArgs = [
    'workspace',
    '--user-data-dir=/test/user data',
    '--extensions-dir=/test/extensions',
  ];
  const visible = {vscodeExecutablePath: executable, launchArgs};
  assert.deepEqual(testHost(executable, launchArgs, true), visible);

  const background = testHost(executable, launchArgs, false);
  if (process.platform === 'darwin') {
    assert.equal(background.vscodeExecutablePath, '/bin/sh');
    assert.deepEqual(background.launchArgs, [
      join(extensionRoot, 'test/helpers/background.sh'),
      executable,
      ...launchArgs,
    ]);
  } else {
    assert.deepEqual(background, visible);
  }
});

test('integration requires the pinned Native Preview archive', async () => {
  await assert.rejects(nativePreview(''), /Set NATIVE_PREVIEW_VSIX/);
  await assert.rejects(
    nativePreview(import.meta.filename),
    /Expected TypeScriptTeam/
  );
});
