import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
} from '@vscode/test-electron';

export const version = '1.140.0';
export const extensionRoot = resolve(import.meta.dirname, '../..');
export const repository = resolve(extensionRoot, '../..');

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

export function ensureLitFixture(name: 'legacy' | 'webcomponents' = 'legacy') {
  const fixture = join(repository, 'tests/fixtures', name);
  if (!existsSync(join(fixture, 'node_modules/lit/package.json'))) {
    execFileSync('pnpm', ['--dir', fixture, 'install', '--frozen-lockfile'], {
      cwd: repository,
      stdio: 'inherit',
    });
  }
}

if (import.meta.main) {
  const native = await nativePreview();
  ensureLitFixture();
  if (process.argv[2] !== '--mocha') ensureLitFixture('webcomponents');
  if (process.argv[2] === '--mocha') {
    const dir = await mkdtemp(join(tmpdir(), 'lit-mocha-'));
    try {
      await installExtensions(dir, native);
      await configure(join(dir, 'profile'));
      execFileSync('vscode-test', [], {
        cwd: extensionRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          LIT_TEST_PROFILE: dir,
          LIT_TEST_VSCODE: native.executable,
        },
      });
    } finally {
      await rm(dir, {recursive: true, force: true, maxRetries: 3});
    }
  }
}
