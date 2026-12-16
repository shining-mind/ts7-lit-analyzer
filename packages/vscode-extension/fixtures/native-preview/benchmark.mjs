import {discoveryFixture} from './discovery-fixture.mjs';
import {
  appendFile,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runTests} from '@vscode/test-electron';
import {
  nativePreview,
  testHost,
  repository,
  extensionRoot,
  installExtensions,
  configure,
  ensureLitFixture,
} from '../../.test-dist/helpers/native-preview.js';

const native = await nativePreview();
ensureLitFixture();
const root = await mkdtemp(join(tmpdir(), 'lit-benchmark-'));
try {
  const workspace = join(root, 'workspace');
  const legacy = join(repository, 'tests/fixtures/legacy');
  await mkdir(join(workspace, 'node_modules'), {recursive: true});
  await symlink(
    join(legacy, 'node_modules/lit'),
    join(workspace, 'node_modules/lit'),
    'dir'
  );
  const discovery = process.argv[4] === 'discovery';
  const files = discovery
    ? await discoveryFixture(workspace)
    : await counterFixture(workspace, legacy);

  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
      },
      files,
    })
  );
  const flags = await installExtensions(root, native);
  const sdk = join(repository, 'node_modules/typescript');
  await configure(join(root, 'profile'), sdk);
  await runTests({
    ...testHost(native.executable, [workspace, ...flags]),
    extensionDevelopmentPath:
      discovery && process.env.TS_API_TIMING_DIR
        ? await instrumentedExtension(root)
        : extensionRoot,
    extensionTestsPath: join(
      import.meta.dirname,
      discovery ? 'discovery.mjs' : 'performance.mjs'
    ),
    extensionTestsEnv: {
      LIT_PERF_SDK: sdk,
      LIT_PERF_REPORT: process.argv[2],
      LIT_PERF_REPEATS: process.argv[3],
      TS_API_TIMING_DIR: process.env.TS_API_TIMING_DIR ?? '',
      LIT_PERF_LAUNCH: String(performance.timeOrigin + performance.now()),
    },
  });
} finally {
  await rm(root, {recursive: true, force: true, maxRetries: 3});
}

async function counterFixture(workspace, legacy) {
  await copyFile(
    join(legacy, 'src/counter-element.ts'),
    join(workspace, 'counter-element.ts')
  );
  await writeFile(
    join(workspace, 'app.ts'),
    [
      "import {html} from 'lit';",
      "import './counter-element.js';",
      "html`<counter-element .count=${'bad'}></counter-element>`;",
      'html`<counter-element .co></counter-element>`;',
    ].join('\n')
  );
  return ['app.ts', 'counter-element.ts'];
}

// Only the counter trial loads this disposable copy. The timed extension and VSIX stay untouched.
async function instrumentedExtension(root) {
  const copy = join(root, 'instrumented');
  await mkdir(join(copy, 'dist'), {recursive: true});
  for (const file of ['package.json', 'dist/index.js']) {
    await copyFile(join(extensionRoot, file), join(copy, file));
  }

  await copyFile(
    join(import.meta.dirname, 'discovery-counters.mjs'),
    join(copy, 'dist/discovery-counters.mjs')
  );
  await appendFile(
    join(copy, 'dist/index.js'),
    `
import {observeDiscovery} from './discovery-counters.mjs';
observeDiscovery({ServerAnalysis, SnapshotFactory, RegistrationIndex, ComponentCollector, Program, API, TimingCollector});
`
  );
  return copy;
}
