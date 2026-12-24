import {join, resolve} from 'node:path';
import {withTemporaryProject} from '../../../tests/project-builder.js';
import {writeOrchestrationWorkspace} from '../../../packages/vscode-extension/test/helpers/orchestration.js';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  runTests,
  testHost,
} from '../../../packages/vscode-extension/test/helpers/native-preview.js';

const [mode = 'host', ...files] = process.argv.slice(2);
const modes = [
  'host',
  'host-ordered',
  'plain',
  'node',
  'services',
  'services-ordered',
  'failure',
];
if (!modes.includes(mode))
  throw new Error('Choose a mode from ' + modes.join(', '));
if (mode === 'plain' || mode === 'node') {
  const {execute} = await import('./vitest.mjs');
  await withTemporaryProject(async ({root, write}) => {
    writeOrchestrationWorkspace(write);
    process.env.PROBE_WORKSPACE = root;
    await execute(mode, files);
  });
} else {
  const native = await nativePreview();
  await withTemporaryProject(async ({root, write}) => {
    writeOrchestrationWorkspace(write);
    const flags = await installExtensions(root, native);
    await configure(join(root, 'profile'));
    await runTests({
      ...testHost(native.executable, [
        join(root, 'orchestration.code-workspace'),
        ...flags,
      ]),
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: resolve(import.meta.dirname, 'host.mjs'),
      extensionTestsEnv: {PROBE_MODE: mode, PROBE_FILES: JSON.stringify(files)},
    });
  });
}
