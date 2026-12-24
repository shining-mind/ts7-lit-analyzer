import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareReferenceWorkspace} from '../helpers/editor-acceptance.js';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  repository,
  runSourceTests,
  testHost,
} from '../../packages/vscode-extension/test/helpers/native-preview.js';

const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-ref-')));
try {
  const native = await nativePreview();
  const flags = await installExtensions(root, native);
  const launch: {
    configurations: {name: string; type: string; args: string[]}[];
  } = JSON.parse(
    await readFile(join(repository, '.vscode/launch.json'), 'utf8')
  );
  const config = launch.configurations.find(
    (entry) => entry.name === 'Reference workspace'
  );
  assert.ok(config);
  assert.equal(config.type, 'extensionHost');
  const [extension, source] = config.args.map((arg) =>
    arg.replace('${workspaceFolder}', repository)
  );
  assert.equal(extension, '--extensionDevelopmentPath=' + extensionRoot);
  assert.equal(source, join(repository, 'tests/fixtures/reference'));
  const shared = process.argv.includes('--shared');
  const workspace = shared
    ? await prepareReferenceWorkspace(join(root, 'shop'))
    : source;
  await configure(
    join(root, 'profile'),
    join(workspace, 'node_modules/typescript')
  );
  await runSourceTests({
    ...testHost(native.executable, [workspace, ...flags], false),
    extensionDevelopmentPath: extensionRoot,
    extensionTestsPath: join(
      import.meta.dirname,
      shared ? 'shared-card-driver.ts' : 'reference-driver.ts'
    ),
    extensionTestsEnv: {
      REFERENCE_WORKSPACE: workspace,
      REFERENCE_NODE: process.execPath,
      REFERENCE_CONSTANT_OPTIONS: process.argv.includes('--constant-options')
        ? '1'
        : '',
    },
  });
} finally {
  await rm(root, {recursive: true, force: true, maxRetries: 3});
}
