import {join} from 'node:path';
import {createTemporaryProject} from '../../../tests/project-builder.js';
import {reporting} from '../../../tests/vitest-defaults.js';
import {writeOrchestrationWorkspace} from './helpers/orchestration.js';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  releaseDesktopRoot,
  runTests,
  testHost,
} from './helpers/native-preview.js';

const native = await nativePreview();
const {root, write} = createTemporaryProject();
try {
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
    extensionTestsEnv: {
      LIT_VITEST_ARGS: JSON.stringify(process.argv.slice(2)),
      LIT_VITEST_REPORTERS: JSON.stringify(
        reporting('extension-host').reporters ?? null
      ),
    },
  });
} finally {
  await releaseDesktopRoot(root);
}
