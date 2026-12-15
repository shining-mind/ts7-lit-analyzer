import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {isBuiltin} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {parseSync, Visitor} from 'rolldown/utils';
import {assertContained, verifyInstalled} from './installed.js';
import {
  extensionRoot,
  nativePreview,
  testHost,
} from '../helpers/native-preview.js';

const notices = 'THIRD_PARTY_NOTICES.txt';

function verifyImports(code: string) {
  const parsed = parseSync('index.js', code);
  assert.deepEqual(parsed.errors, []);
  function check(id: unknown) {
    assert.ok(
      typeof id === 'string' && (id === 'vscode' || isBuiltin(id)),
      'Unexpected external module: ' + String(id)
    );
  }
  new Visitor({
    ImportDeclaration(node) {
      check(node.source.value);
    },
    ExportNamedDeclaration(node) {
      if (node.source) check(node.source.value);
    },
    ExportAllDeclaration(node) {
      check(node.source.value);
    },
    ImportExpression(node) {
      check(node.source.type === 'Literal' && node.source.value);
    },
    CallExpression(node) {
      if (
        node.callee.type === 'Identifier' &&
        ['require', '__require'].includes(node.callee.name)
      ) {
        const arg = node.arguments[0];
        check(arg?.type === 'Literal' && arg.value);
      }
    },
  }).visit(parsed.program);
}

async function verifyRuntime(root: string) {
  await assertContained(root);
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.ok(
    pkg.extensionDependencies?.includes('TypeScriptTeam.native-preview'),
    'Missing native-preview extension dependency'
  );
  assert.equal(pkg.main, './dist/index.js');
  assert.deepEqual((await readdir(root)).map((s) => s.toLowerCase()).sort(), [
    'dist',
    'license.txt',
    'package.json',
    'readme.md',
  ]);
  assert.deepEqual(
    (await readdir(join(root, 'dist'))).sort(),
    [notices, 'index.js'].sort()
  );
  assert.equal(
    await readFile(join(root, 'LICENSE.txt'), 'utf8'),
    await readFile(join(extensionRoot, 'LICENSE'), 'utf8')
  );
  const text = await readFile(join(root, 'dist', notices), 'utf8');
  for (const name of [
    'entities',
    'parse5',
    'rolldown',
    'semver',
    'typescript',
    'vscode-jsonrpc',
  ]) {
    assert.ok(text.includes(name + '@'), 'Missing license for ' + name);
  }
  assert.ok(text.includes('typescript@7.1.0-beta'));
  assert.equal(
    text,
    await readFile(join(extensionRoot, 'dist', notices), 'utf8')
  );
  const code = await readFile(join(root, pkg.main), 'utf8');
  verifyImports(code);
  assert.ok(
    code === (await readFile(join(extensionRoot, 'dist/index.js'), 'utf8')),
    'Packaged code differs from the built entry'
  );
}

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

test('VSIX verification rejects incomplete artifacts and installs the original', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'lit-package-test-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const archive = join(temp, 'release.vsix');
  await assertContained(join(extensionRoot, 'dist'));
  execFileSync('pnpm', ['run', 'package:vsix', '--out', archive], {
    cwd: extensionRoot,
    stdio: 'inherit',
  });
  execFileSync('unzip', ['-q', archive, '-d', temp]);
  const root = join(temp, 'extension');
  await verifyRuntime(root);
  assert.match(
    await readFile(join(temp, 'extension.vsixmanifest'), 'utf8'),
    /Id="Microsoft\.VisualStudio\.Code\.ExtensionDependencies" Value="TypeScriptTeam\.native-preview"/
  );

  async function corrupt(
    path: string,
    change: (text: string) => string,
    error: RegExp
  ) {
    const file = join(root, path);
    const original = await readFile(file, 'utf8');
    try {
      await writeFile(file, change(original));
      await assert.rejects(verifyRuntime(root), error);
    } finally {
      await writeFile(file, original);
    }
  }

  await t.test('reject external runtime imports', () =>
    corrupt(
      'dist/index.js',
      (text) => text + "\nimport 'typescript/async';",
      /Unexpected external module: typescript\/async/
    )
  );
  await t.test('reject missing attribution', () =>
    corrupt(
      join('dist', notices),
      (text) => text.split('vscode-jsonrpc@')[0]!,
      /Missing license for vscode-jsonrpc/
    )
  );
  await t.test('require Native Preview', () =>
    corrupt(
      'package.json',
      (text) => {
        const pkg = JSON.parse(text);
        delete pkg.extensionDependencies;
        return JSON.stringify(pkg);
      },
      /Missing native-preview extension dependency/
    )
  );
  await t.test('reject links outside the deployment', async () => {
    await symlink(archive, join(root, 'link'));
    await assert.rejects(verifyRuntime(root), /Unexpected link/);
  });
  await t.test('exercise installed production entry', () =>
    verifyInstalled(archive)
  );
});
