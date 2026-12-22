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
  const grammars = ['ts', 'tsx', 'js', 'js.jsx'].flatMap((host) => [
    'lit.templates.' + host,
    'lit.substitutions.' + host,
  ]);
  assert.deepEqual(
    pkg.contributes.grammars.map(
      (entry: {scopeName: string}) => entry.scopeName
    ),
    grammars,
    'Missing grammar contribution'
  );
  for (const entry of pkg.contributes.grammars) {
    assert.equal(entry.path, './dist/' + entry.scopeName + '.json');
    const grammar = await readFile(join(root, entry.path), 'utf8');
    assert.equal(
      grammar,
      await readFile(join(extensionRoot, entry.path), 'utf8'),
      'Broken grammar'
    );
    assert.equal(JSON.parse(grammar).scopeName, entry.scopeName);
  }

  const assets = [
    'NOTICE.md',
    'vscode-lit-html.LICENSE',
    'vscode-styled-components.LICENSE',
  ];
  assert.deepEqual((await readdir(join(root, 'syntaxes'))).sort(), assets);
  for (const file of assets) {
    const text = await readFile(join(root, 'syntaxes', file), 'utf8');
    assert.equal(
      text,
      await readFile(join(extensionRoot, 'syntaxes', file), 'utf8'),
      'Missing grammar attribution'
    );
    assert.match(text, file === 'NOTICE.md' ? /a518bf7/ : /Copyright/);
  }

  assert.equal(pkg.main, './dist/index.js');
  assert.equal(pkg.icon, 'icon.png');
  const imageBase =
    'https://raw.githubusercontent.com/ts7-lit-analyzer/ts7-lit-analyzer/main/packages/vscode-extension/';
  const guide = await readFile(join(extensionRoot, 'MARKETPLACE.md'), 'utf8');
  const readme = await readFile(join(root, 'readme.md'), 'utf8');
  assert.ok(
    readme.includes(`src="${imageBase}media/live-bindings.gif"`),
    'Missing live bindings demo'
  );
  assert.doesNotMatch(
    readme,
    /icon\.png/,
    'Duplicate extension icon in README'
  );
  assert.equal(
    readme.replaceAll(imageBase, ''),
    guide,
    'Packaged README differs from the Marketplace description'
  );
  assert.deepEqual(
    await readFile(join(root, pkg.icon)),
    await readFile(join(extensionRoot, pkg.icon)),
    'Packaged icon differs from the extension icon'
  );
  assert.deepEqual((await readdir(root)).map((s) => s.toLowerCase()).sort(), [
    'dist',
    'icon.png',
    'license.txt',
    'package.json',
    'readme.md',
    'syntaxes',
  ]);
  assert.deepEqual(
    (await readdir(join(root, 'dist'))).sort(),
    [notices, 'index.js', ...grammars.map((name) => name + '.json')].sort()
  );
  assert.equal(
    await readFile(join(root, 'LICENSE.txt'), 'utf8'),
    await readFile(join(extensionRoot, 'LICENSE'), 'utf8')
  );
  const text = await readFile(join(root, 'dist', notices), 'utf8');
  for (const name of [
    '@jridgewell/sourcemap-codec',
    '@vscode/web-custom-data',
    'entities',
    'parse5',
    'rolldown',
    'semver',
    'typescript',
    'vscode-jsonrpc',
    'vscode-css-languageservice',
    'vscode-languageserver-textdocument',
    '@vscode/l10n',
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
    code.includes('A space-separated list of the classes'),
    'Missing offline HTML data'
  );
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

  await t.test('reject missing injections', () =>
    corrupt(
      'package.json',
      (text) => {
        const pkg = JSON.parse(text);
        pkg.contributes.grammars.pop();
        return JSON.stringify(pkg);
      },
      /Missing grammar contribution/
    )
  );
  await t.test('reject broken includes', () =>
    corrupt(
      'dist/lit.templates.ts.json',
      (text) => text.replace('source.css', 'missing.language'),
      /Broken grammar/
    )
  );
  await t.test('reject missing grammar licenses', () =>
    corrupt(
      'syntaxes/vscode-lit-html.LICENSE',
      () => '',
      /Missing grammar attribution/
    )
  );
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
