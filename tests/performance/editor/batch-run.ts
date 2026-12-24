import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {prepareWorkspace} from '../batch-fixture.js';
import {dirname, join} from 'node:path';
import {
  runSourceTests,
  nativePreview,
  testHost,
  repository,
  configure,
  installExtensions,
} from '../../../packages/vscode-extension/test/helpers/native-preview.js';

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
  const [workspace, arm, size, report] = process.argv.slice(2);
  if (!workspace || !arm || !size || report === undefined)
    throw new Error('Expected workspace, arm, size and report');
  await launch(workspace, arm, size, report);
}

async function launch(
  workspace: string,
  arm: string,
  size: string,
  report: string
) {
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
  await runSourceTests({
    ...testHost(native.executable, [workspace, ...flags]),
    extensionDevelopmentPath: driver,
    extensionTestsPath: join(import.meta.dirname, 'batch.ts'),
    extensionTestsEnv: {
      LIT_PERF_SDK: sdk,
      LIT_PERF_REPORT: report,
      LIT_BATCH_ARM: arm,
      LIT_BATCH_SIZE: size,
      TS_API_TIMING_DIR: process.env.TS_API_TIMING_DIR ?? '',
    },
  });
}
