import {join} from 'node:path';
import {withTemporaryProject} from '../../../tests/project-builder.js';
import {writeOrchestrationWorkspace} from './helpers/orchestration.js';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  runTests,
  testHost,
} from './helpers/native-preview.js';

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
    extensionTestsPath: join(import.meta.dirname, 'extension-host.ts'),
    extensionTestsEnv: {LIT_VITEST_ARGS: JSON.stringify(process.argv.slice(2))},
  });
});
