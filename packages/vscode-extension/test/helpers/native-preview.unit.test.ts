import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'vitest';
import {
  extensionRoot,
  nativePreview,
  nativePreviewDigest,
  testHost,
} from './native-preview.js';

const expectedDigests = {
  'linux-x64':
    'b337274bc4c275e4acb51e0bc06bc29e3e8b2b61e9e5da165988f81164b16967',
  'linux-arm64':
    '0edce174a2f2a945c5dd281fb16ba3cbf874549123d8c95e6bbf6eb8263a9b0f',
  'darwin-x64':
    '84338ddb305b47d92976b81cefaa3d79069ba0d624750da644ef8180264c1b42',
  'darwin-arm64':
    '5c109385db6235fea538c303168266ae54036d839dfd5571c9f59daaea8ccde1',
};

test.each(Object.entries(expectedDigests))(
  'Native Preview pins the %s archive',
  (target, digest) => {
    assert.equal(nativePreviewDigest(target), digest);
  }
);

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
  if (!Object.hasOwn(expectedDigests, target)) {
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
