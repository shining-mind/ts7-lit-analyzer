import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {prepareEditorProject} from '../../../tests/helpers/editor-acceptance.js';
import {
  configure,
  installExtensions,
  nativePreview,
  releaseDesktopRoot,
  testHost,
} from '../test/helpers/native-preview.js';
import {runInstalledCheck} from '../test/packaging/installed-entry.js';

// A normal extension test exits on reload. Use a disposable driver extension
// that resumes from disk in the next host, alongside the installed VSIX.
export async function verifyReload(
  root: string,
  executable: string,
  signal: AbortSignal
) {
  signal.throwIfAborted();
  root = await realpath(root);
  const workspace = await prepareEditorProject(
    join(root, 'reload-workspace'),
    250
  );
  const driver = join(root, 'reload-driver');
  // Electron's Unix socket also includes the profile path. Keep it short
  // under the platform's per-user temporary directory.
  const profile = join(root, 'r');
  await configure(profile, join(workspace, 'node_modules/typescript'));
  await mkdir(driver);
  await copyFile(
    join(import.meta.dirname, 'reload-driver.ts'),
    join(driver, 'index.ts')
  );
  await writeFile(
    join(driver, 'package.json'),
    JSON.stringify({
      publisher: 'ts7-lit-analyzer',
      name: 'reload-driver',
      type: 'module',
      version: '0.0.0',
      engines: {vscode: '^1.140.0'},
      // Join the analyzer's language activation on reload. The wildcard
      // starts the driver in the initial window before any files are open.
      activationEvents: ['onLanguage:typescript', '*'],
      main: './index.ts',
    })
  );
  const {vscodeExecutablePath, launchArgs} = testHost(
    executable,
    [
      workspace,
      '--new-window',
      // This disposable reload driver bypasses @vscode/test-electron's
      // launcher. Match its Linux startup without a setuid Chrome helper.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      '--disable-workspace-trust',
      '--disable-updates',
      '--skip-welcome',
      '--skip-release-notes',
      '--extensionDevelopmentPath=' + driver,
      '--user-data-dir=' + profile,
      '--extensions-dir=' + join(root, 'extensions'),
    ],
    false
  );
  signal.throwIfAborted();
  const child = spawn(vscodeExecutablePath, launchArgs, {
    cwd: root,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (data) => {
    errors = (errors + data).slice(-2000);
  });
  const exit = once(child, 'exit');
  const report = join(root, 'reload-report.json');
  try {
    const end = Date.now() + 100000;
    while (
      !existsSync(report) &&
      Date.now() < end &&
      child.exitCode === null &&
      !child.signalCode
    )
      await delay(100, undefined, {signal});
    signal.throwIfAborted();
    assert.ok(existsSync(report), 'Missing isolated reload report. ' + errors);
    const {runs, error} = JSON.parse(await readFile(report, 'utf8'));
    assert.ok(!error, error);
    assert.deepEqual(
      runs.map((run: {early: boolean}) => run.early),
      [false, true]
    );
    console.log(
      'Verified passive reload, first definition and event request, dormant tabs, incomplete quote insertion and reactivation (ms)',
      runs
    );
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await exit;
    } finally {
      clearTimeout(timeout);
    }
  }
}

if (import.meta.main) {
  await runInstalledCheck(async (archive, signal) => {
    const native = await nativePreview();
    const root = await mkdtemp(join(tmpdir(), 'lit-reload-'));
    try {
      signal.throwIfAborted();
      await installExtensions(root, native, archive);
      await verifyReload(root, native.executable, signal);
    } finally {
      await releaseDesktopRoot(root);
    }
  });
}
