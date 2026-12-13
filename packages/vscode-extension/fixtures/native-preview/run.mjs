import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  runTests,
} from '@vscode/test-electron';

const providers = process.argv.includes('--providers');
const archive = process.env.NATIVE_PREVIEW_VSIX;
assert.ok(
  archive,
  'Set NATIVE_PREVIEW_VSIX to the pinned native-preview archive.'
);
const bytes = await readFile(archive);
assert.equal(
  createHash('sha256').update(bytes).digest('hex'),
  '5c109385db6235fea538c303168266ae54036d839dfd5571c9f59daaea8ccde1',
  'Expected TypeScriptTeam.native-preview 1.0.2 for darwin-arm64'
);
const sdk = resolve(import.meta.dirname, '../../../../node_modules/typescript');
const executable = await downloadAndUnzipVSCode({
  version: '1.140.0',
  cachePath: resolve(import.meta.dirname, '../../.vscode-test'),
});
const root = await mkdtemp(join(tmpdir(), 'lit-native-probe-'));
const workspace = join(root, 'workspace');
const second = join(root, 'second');
const folders = join(root, 'routing.code-workspace');
const driver = join(root, 'driver');
const extensionsFlag = `--extensions-dir=${join(root, 'extensions')}`;
const profile = join(root, 'profile');
const vsix = join(root, 'native-preview.vsix');
try {
  await mkdir(join(profile, 'User'), {recursive: true});
  await mkdir(workspace);
  await mkdir(driver);
  await mkdir(second);
  await mkdir(join(workspace, 'lib'));
  await writeFile(
    folders,
    JSON.stringify({
      folders: [{path: 'workspace'}, {path: 'second'}],
    })
  );
  await writeFile(join(workspace, 'shared.ts'), 'export const shared = true;');
  await writeFile(join(workspace, 'loose.ts'), 'export const loose = true;');
  await writeFile(
    join(workspace, 'lib/tsconfig.json'),
    JSON.stringify({
      compilerOptions: {composite: true},
      files: ['element.ts'],
    })
  );
  await writeFile(
    join(workspace, 'lib/element.ts'),
    "export class Reference extends HTMLElement { value = 1; }\ncustomElements.define('x-reference', Reference);\n"
  );
  await writeFile(
    join(second, 'tsconfig.json'),
    JSON.stringify({
      files: ['other.ts', '../workspace/shared.ts'],
      references: [{path: '../workspace/lib'}],
    })
  );
  await writeFile(
    join(second, 'other.ts'),
    "import '../workspace/lib/element.js';\n"
  );
  await mkdir(join(workspace, 'node_modules'));
  await symlink(
    resolve(
      import.meta.dirname,
      '../../../../tests/fixtures/legacy/node_modules/lit'
    ),
    join(workspace, 'node_modules/lit'),
    'dir'
  );
  await writeFile(vsix, bytes);
  await writeFile(
    join(driver, 'package.json'),
    JSON.stringify({
      name: 'lit-connection-probe',
      publisher: 'ts7-lit-analyzer',
      version: '0.0.0',
      engines: {vscode: '^1.140.0'},
    })
  );
  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
      },
      files: ['app.ts', 'counter.ts', 'shared.ts'],
    })
  );
  await writeFile(
    join(workspace, 'counter.ts'),
    "export class Counter extends HTMLElement { declare count: number }\ncustomElements.define('x-counter',Counter);\n"
  );
  await writeFile(
    join(workspace, 'app.ts'),
    "import {html} from 'lit';\nimport type {Counter} from './counter.js';\ndeclare const counter: Counter;\nhtml`<x-counter .count=${'bad'}></x-counter>`;\ncounter.count = 'bad';\n"
  );
  if (providers) {
    const {createFixture} = await import('./provider-fixture.mjs');
    await createFixture(workspace);
  }
  execFileSync(
    resolveCliPathFromVSCodeExecutablePath(executable),
    [`--user-data-dir=${profile}`, extensionsFlag, '--install-extension', vsix],
    {stdio: 'inherit', timeout: 60000}
  );
  for (const bundled of providers ? [false] : [true, false]) {
    const userData = bundled ? join(root, 'bundled') : profile;
    await mkdir(join(userData, 'User'), {recursive: true});
    await writeFile(
      join(userData, 'User', 'settings.json'),
      JSON.stringify({
        'js/ts.experimental.useTsgo': true,
        ...(!bundled ? {'js/ts.tsdk.path': sdk} : {}),
        'extensions.autoUpdate': 'off',
        'extensions.autoCheckUpdates': false,
        'files.autoSave': 'off',
        'telemetry.telemetryLevel': 'off',
      })
    );
    const settingsPath = join(userData, 'User', 'settings.json');
    const before = await readFile(settingsPath, 'utf8');
    await runTests({
      vscodeExecutablePath: executable,
      extensionDevelopmentPath: providers
        ? resolve(import.meta.dirname, '../..')
        : driver,
      extensionTestsPath: join(
        import.meta.dirname,
        providers ? 'providers.mjs' : 'probe.mjs'
      ),
      extensionTestsEnv: {LIT_PROBE_BUNDLED: bundled ? '1' : '0'},
      launchArgs: [folders, `--user-data-dir=${userData}`, extensionsFlag],
    });
    if (providers)
      assert.equal(
        await readFile(settingsPath, 'utf8'),
        before,
        'User settings changed'
      );
  }
} finally {
  await rm(root, {force: true, recursive: true, maxRetries: 3});
}
