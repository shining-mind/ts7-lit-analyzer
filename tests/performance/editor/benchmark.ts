import {prepareCatalog} from '../../scenarios/catalog.js';
import {typingFixture} from './typing-fixture.js';
import {discoveryFixture} from '../../../packages/vscode-extension/test/helpers/discovery-fixture.js';
import {
  readFile,
  readdir,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  runTests,
  runSourceTests,
  nativePreview,
  testHost,
  repository,
  extensionRoot,
  installExtensions,
  configure,
  ensureLitFixture,
} from '../../../packages/vscode-extension/test/helpers/native-preview.js';

const native = await nativePreview();
ensureLitFixture();
const root = await mkdtemp(join(tmpdir(), 'lit-benchmark-'));
try {
  const workspace = join(root, 'workspace');
  const fixture = process.argv[4];
  const catalog = fixture === 'catalog';
  const typing = fixture === 'typing';
  const discovery = fixture === 'discovery';
  if (catalog) {
    await prepareCatalog(workspace);
  } else {
    await prepareControl(workspace, typing, discovery);
  }
  const flags = await installExtensions(root, native);
  const sdk = join(catalog ? workspace : repository, 'node_modules/typescript');
  await configure(join(root, 'profile'), sdk);
  const sourceDriver = typing || discovery || catalog;
  const launch = sourceDriver ? runSourceTests : runTests;
  await launch({
    ...testHost(native.executable, [workspace, ...flags]),
    extensionDevelopmentPath:
      sourceDriver && process.env.TS_API_TIMING_DIR
        ? await instrumentedExtension(root)
        : extensionRoot,
    extensionTestsPath: join(
      import.meta.dirname,
      sourceDriver ? fixture + '.ts' : 'performance.ts'
    ),
    extensionTestsEnv: {
      LIT_TEST_STATIC_DRIVER: '1',
      LIT_PERF_CATALOG: catalog ? '1' : '',
      LIT_PERF_TYPING: typing ? '1' : '',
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

async function prepareControl(
  workspace: string,
  typing: boolean,
  discovery: boolean
) {
  const reference = join(repository, 'tests/fixtures/reference');
  const inputs = join(reference, 'apps/playground/inputs');
  await mkdir(join(workspace, 'node_modules'), {recursive: true});
  await symlink(
    join(reference, 'node_modules/lit'),
    join(workspace, 'node_modules/lit'),
    'dir'
  );
  const files = typing
    ? await typingFixture(workspace)
    : discovery
      ? await discoveryFixture(workspace)
      : await counterFixture(workspace, inputs);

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
}

async function counterFixture(workspace: string, inputs: string) {
  await copyFile(
    join(inputs, 'src/counter-element.ts'),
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
async function instrumentedExtension(root: string) {
  const copy = join(root, 'instrumented');
  await mkdir(join(copy, 'dist'), {recursive: true});
  await copyFile(
    join(extensionRoot, 'package.json'),
    join(copy, 'package.json')
  );
  for (const file of await readdir(join(extensionRoot, 'dist'))) {
    if (file === 'index.js' || file.endsWith('.json')) {
      await copyFile(
        join(extensionRoot, 'dist', file),
        join(copy, 'dist', file)
      );
    }
  }

  await copyFile(
    join(import.meta.dirname, 'discovery-counters.ts'),
    join(copy, 'dist/discovery-counters.ts')
  );
  const path = join(copy, 'dist/index.js');
  const source = await readFile(path, 'utf8');
  const hook = 'timing?.recordSourceFileFetched(';
  const nodeHook = /\b(sf|this)\._timing\?\.recordMaterialization\(\);/g;
  if (source.match(nodeHook)?.length !== 3)
    throw new Error('Missing TS7 node counters');
  if (!source.includes(hook)) throw new Error('Missing TS7 source counter');
  const framework = /async function collectFrameworkMetadata\([^)]*\) \{/;
  const provenance = /async function collectConsumerProvenance\([^)]*\) \{/;
  if (!framework.test(source) || !provenance.test(source)) {
    throw new Error('Missing discovery pass counters');
  }
  await writeFile(
    path,
    source
      .replace(
        framework,
        '$& observeSource("frameworkScans", context.sourceFiles.length);'
      )
      .replace(
        provenance,
        '$& observeSource("provenanceScans", modules.length);'
      )
      .replace(nodeHook, 'observeSource($1.fileName);$&')
      .replace(hook, 'observeSource(this.fileName, data.byteLength);' + hook) +
      `
import {observeDiscovery} from './discovery-counters.ts';
const observeSource = observeDiscovery({ServerAnalysis, SnapshotFactory, RegistrationIndex, ComponentCollector, Program, API, TimingCollector, LazyQueryTracker, TemplateAnalysisSessionImpl});
`
  );
  return copy;
}
