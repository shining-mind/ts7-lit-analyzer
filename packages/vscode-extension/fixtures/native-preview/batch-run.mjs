import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {prepareWorkspace} from '../../../../tests/performance/batch-fixture.mjs';
import {dirname, join} from 'node:path';
import {runTests} from '@vscode/test-electron';
import {
  nativePreview,
  testHost,
  repository,
  configure,
  installExtensions,
} from '../../.test-dist/helpers/native-preview.js';

if (process.argv[2] === '--verify') {
  const temp = await mkdtemp(join(tmpdir(), 'lit-batch-host-'));
  try {
    const workspace = join(await realpath(temp), 'workspace');
    prepareWorkspace(workspace, 'editor');
    await launch(workspace, 'verify', '4', '');
  } finally {
    await rm(temp, {recursive: true, force: true, maxRetries: 3});
  }
} else {
  await launch(...process.argv.slice(2));
}

async function launch(workspace, arm, size, report) {
  const root = dirname(workspace);
  const driver = join(root, 'driver');
  await mkdir(driver);
  await writeFile(
    join(driver, 'package.json'),
    JSON.stringify({
      name: 'lit-batch-probe',
      publisher: 'ts7-lit-analyzer',
      version: '0.0.0',
      engines: {vscode: '^1.140.0'},
    })
  );
  const native = await nativePreview();
  const flags = await installExtensions(root, native);
  const sdk = join(repository, 'node_modules/typescript');
  await configure(join(root, 'profile'), sdk);
  await runTests({
    ...testHost(native.executable, [workspace, ...flags]),
    extensionDevelopmentPath: driver,
    extensionTestsPath: join(import.meta.dirname, 'batch.mjs'),
    extensionTestsEnv: {
      LIT_PERF_SDK: sdk,
      LIT_PERF_REPORT: report,
      LIT_BATCH_ARM: arm,
      LIT_BATCH_SIZE: size,
      TS_API_TIMING_DIR: process.env.TS_API_TIMING_DIR ?? '',
    },
  });
}
