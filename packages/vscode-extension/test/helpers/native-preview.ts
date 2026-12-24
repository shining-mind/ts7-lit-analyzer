import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  runTests,
  type TestOptions,
} from '@vscode/test-electron';

export {runTests};

/** Load the selected TypeScript driver in the editor process with scoped resolution. */
export function runSourceTests(options: TestOptions) {
  return runTests({
    ...options,
    extensionTestsPath: join(import.meta.dirname, 'source-driver.ts'),
    extensionTestsEnv: {
      ...options.extensionTestsEnv,
      LIT_TEST_DRIVER: options.extensionTestsPath,
    },
  });
}

export const version = '1.140.0';
export const extensionRoot = resolve(import.meta.dirname, '../..');
export const repository = resolve(extensionRoot, '../..');

/** A managed run keeps all profiles until the owner stops the last host. */
export async function releaseDesktopRoot(root: string) {
  if (dirname(root) === process.env.LIT_DESKTOP_ROOT) return;
  await rm(root, {force: true, recursive: true, maxRetries: 3});
}

export async function nativePreview(archive = process.env.NATIVE_PREVIEW_VSIX) {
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
  assert.equal(
    process.platform + '-' + process.arch,
    'darwin-arm64',
    'The pinned native-preview archive requires macOS arm64'
  );
  const executable = await downloadAndUnzipVSCode({
    version,
    cachePath: join(extensionRoot, '.vscode-test'),
  });
  return {bytes, executable};
}

export function testHost(
  executable: string,
  launchArgs: string[],
  showWindow = process.env.LIT_TEST_SHOW_WINDOW === '1'
) {
  if (process.platform !== 'darwin' || showWindow) {
    return {vscodeExecutablePath: executable, launchArgs};
  }

  const launcher = join(extensionRoot, 'test/helpers/background.sh');
  return {
    vscodeExecutablePath: '/bin/sh',
    launchArgs: [launcher, executable, ...launchArgs],
  };
}

export async function installExtensions(
  root: string,
  native: Awaited<ReturnType<typeof nativePreview>>,
  product?: string
) {
  const vsix = join(root, 'native-preview.vsix');
  await writeFile(vsix, native.bytes);
  const flags = [
    '--user-data-dir=' + join(root, 'profile'),
    '--extensions-dir=' + join(root, 'extensions'),
  ];
  for (const archive of product ? [vsix, product] : [vsix]) {
    execFileSync(
      resolveCliPathFromVSCodeExecutablePath(native.executable),
      [...flags, '--install-extension', archive],
      {cwd: root, stdio: 'inherit', timeout: 60000}
    );
  }
  return flags;
}

export async function configure(profile: string, sdk?: string) {
  const settings = join(profile, 'User', 'settings.json');
  await mkdir(join(profile, 'User'), {recursive: true});
  await writeFile(
    settings,
    JSON.stringify({
      'js/ts.experimental.useTsgo': true,
      ...(sdk ? {'js/ts.tsdk.path': sdk} : {}),
      'extensions.autoUpdate': 'off',
      'extensions.autoCheckUpdates': false,
      'files.autoSave': 'off',
      'telemetry.telemetryLevel': 'off',
    })
  );
  return settings;
}

export function ensureLitFixture() {
  const fixture = join(repository, 'tests/fixtures/reference');
  if (!existsSync(join(fixture, 'node_modules/lit/package.json'))) {
    throw new Error(
      'Prepare the reference workspace with pnpm fixtures:reference'
    );
  }
}
