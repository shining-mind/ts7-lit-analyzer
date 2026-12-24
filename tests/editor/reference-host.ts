import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, realpath, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {prepareReferenceWorkspace} from '../helpers/editor-acceptance.js';
import {
  extensionRoot,
  installExtensions,
  nativePreview,
  releaseDesktopRoot,
  repository,
  runSourceTests,
  testHost,
} from '../../packages/vscode-extension/test/helpers/native-preview.js';

const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-ref-')));
try {
  const native = await nativePreview();
  const [, extensionsDir] = await installExtensions(root, native);
  // Resolve the checked-in launch config against a clean workspace root.
  // Its sources are real, but F5 cannot inherit another run's user settings.
  for (const dir of ['packages', 'tests']) {
    await symlink(join(repository, dir), join(root, dir), 'dir');
  }
  const launch: {
    configurations: {
      name: string;
      type: string;
      request: string;
      preLaunchTask: string;
      args: string[];
    }[];
  } = JSON.parse(
    await readFile(join(repository, '.vscode/launch.json'), 'utf8')
  );
  const config = launch.configurations.find(
    (entry) => entry.name === 'Reference workspace'
  );
  assert.ok(config);
  assert.equal(config.type, 'extensionHost');
  assert.equal(config.request, 'launch');
  const tasks: {
    tasks: {label: string; type: string; command: string; args: string[]}[];
  } = JSON.parse(
    await readFile(join(repository, '.vscode/tasks.json'), 'utf8')
  );
  const task = tasks.tasks.find((item) => item.label === config.preLaunchTask);
  assert.ok(task);
  assert.equal(task.type, 'process');
  assert.equal(task.command, 'node');
  assert.deepEqual(task.args, ['tests/editor/prepare-reference-profile.ts']);
  await promisify(execFile)(task.command, task.args, {
    cwd: root,
    timeout: 10000,
  });

  const [extension, source, ...flags] = config.args.map((arg) =>
    arg.replace('${workspaceFolder}', root)
  );
  const prefix = '--extensionDevelopmentPath=';
  assert.ok(extension.startsWith(prefix));
  // Open the physical checkout, as the developer would. A symlinked workspace
  // root would also change how TypeScript resolves the project reference.
  const developmentPath = await realpath(extension.slice(prefix.length));
  const reference = await realpath(source);
  assert.equal(developmentPath, extensionRoot);
  assert.equal(reference, join(repository, 'tests/fixtures/reference'));
  const editorFlags = [...flags, extensionsDir];
  assert.deepEqual(editorFlags, [
    '--user-data-dir=' + join(root, '.test-dist/f5'),
    '--extensions-dir=' + join(root, 'extensions'),
  ]);

  const shared = process.argv.includes('--shared');
  const workspace = shared
    ? await prepareReferenceWorkspace(join(root, 'shop'))
    : reference;
  await runSourceTests({
    ...testHost(native.executable, [workspace, ...editorFlags], false),
    extensionDevelopmentPath: developmentPath,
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
  await releaseDesktopRoot(root);
}
