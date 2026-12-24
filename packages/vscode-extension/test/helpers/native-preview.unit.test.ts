import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'vitest';
import {
  extensionRoot,
  nativePreview,
  nativePreviewDigest,
  testHost,
} from './native-preview.js';

const targets = ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64'];

test('Native Preview pins separate Linux and macOS archives for each CPU', () => {
  const digests = targets.map(nativePreviewDigest);
  for (const digest of digests) {
    assert.match(digest, /^[0-9a-f]{64}$/);
  }
  assert.equal(new Set(digests).size, targets.length);
});

test('an unsupported Native Preview target never falls back to another archive', () => {
  for (const target of [
    'linux-arm',
    'linux-ia32',
    'freebsd-x64',
    'win32-x64',
  ]) {
    assert.throws(() => nativePreviewDigest(target), new RegExp(target));
  }
});

test('editor tests preserve the isolated profile in background and visible launches', () => {
  const executable =
    process.platform === 'darwin'
      ? '/test/Visual Studio Code.app/Contents/MacOS/Code'
      : '/test/VS Code/code';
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

test('editor setup checks the archive against the current host before launch', async () => {
  const target = `${process.platform}-${process.arch}`;
  await assert.rejects(nativePreview(''), /Set NATIVE_PREVIEW_VSIX/);
  if (!targets.includes(target)) {
    await assert.rejects(nativePreview(import.meta.filename), /No pinned/);
    return;
  }

  await assert.rejects(
    nativePreview(join(import.meta.dirname, 'missing.vsix')),
    {
      code: 'ENOENT',
    }
  );
  await assert.rejects(nativePreview(import.meta.filename), {
    expected: nativePreviewDigest(target),
    message: new RegExp(
      `Expected TypeScriptTeam.native-preview 1.0.2 for ${target}`
    ),
  });
});
