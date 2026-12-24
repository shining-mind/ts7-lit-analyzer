import assert from 'node:assert/strict';
import {
  cp,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {
  assertBlockMap,
  bundledBindings,
  documentedBase,
} from '../helpers/declaration-fixture.js';
import {runTests} from '@vscode/test-electron';
import {
  configure,
  ensureLitFixture,
  extensionRoot,
  installExtensions,
  nativePreview,
  releaseDesktopRoot,
  repository,
  testHost,
} from '../helpers/native-preview.js';

export async function assertContained(root: string) {
  const entries = await readdir(root, {recursive: true, withFileTypes: true});
  for (const entry of entries) {
    assert.ok(
      !entry.isSymbolicLink(),
      'Unexpected link in deployment: ' + join(entry.parentPath, entry.name)
    );
  }
}

/** Copy packages out of pnpm's virtual store without retaining the workspace symlinks. */
async function copyPackage(source: string, target: string) {
  const path = await realpath(source);
  await cp(path, target, {
    recursive: true,
    filter: (file) => basename(file) !== 'node_modules',
  });
  return path;
}

async function fixture(root: string) {
  const reference = join(repository, 'tests/fixtures/reference');
  const inputs = join(reference, 'apps/playground/inputs');
  const workspace = join(root, 'workspace');
  await mkdir(join(workspace, 'src'), {recursive: true});
  for (const name of ['counter-element.ts', 'incompatible-type-binding.ts']) {
    await copyFile(join(inputs, 'src', name), join(workspace, 'src', name));
  }
  await writeFile(
    join(workspace, 'src/style-card.ts'),
    [
      '/** @csspart heading - Heading text */',
      'export class StyleCard extends HTMLElement {}',
      "customElements.define('x-style-card', StyleCard);",
    ].join('\n')
  );
  for (const language of ['css', 'scss']) {
    await writeFile(
      join(workspace, 'src/first.' + language),
      'x-style-card::part(missing) { backg: none }\nx-style-card::part(he'
    );
  }
  const copied = new Map<string, string>();
  async function copyDependency(modules: string, name: string) {
    const source = await realpath(join(modules, name));
    if (copied.has(name)) {
      assert.equal(copied.get(name), source);
      return;
    }
    copied.set(name, source);
    await copyPackage(source, join(workspace, 'node_modules', name));
    const manifest = JSON.parse(
      await readFile(join(source, 'package.json'), 'utf8')
    );
    const siblings = name.startsWith('@')
      ? dirname(dirname(source))
      : dirname(source);
    for (const id of Object.keys(manifest.dependencies ?? {}))
      await copyDependency(siblings, id);
  }
  await copyDependency(join(reference, 'node_modules'), 'lit');
  const build = join(root, 'build');
  const fixtureModule = join(
    repository,
    'tests/helpers/declaration-metadata.ts'
  );
  const {fixture: buildFixture, base, bundleBase} = await import(fixtureModule);
  const baseSource = documentedBase(base);
  const app = await buildFixture(build, {
    installed: true,
    declarationMap: true,
    baseSource,
  });
  const target = join(workspace, 'node_modules/metadata-kit');
  const installed = join(build, 'node_modules/metadata-kit');
  await cp(join(installed, 'dist'), join(target, 'dist'), {recursive: true});
  await copyFile(join(installed, 'package.json'), join(target, 'package.json'));
  await cp(join(installed, 'src'), join(target, 'src'), {recursive: true});
  await rm(join(target, 'dist/cards.d.ts.map'));

  const helper = await bundleBase(join(target, 'dist/base.js'));
  const {installBundledMixin, buttonExample, thumbnailExample} = await import(
    join(repository, 'tests/helpers/bundled-mixin.ts')
  );
  await installBundledMixin(join(workspace, 'node_modules'), helper);
  await writeFile(join(workspace, 'src/thumbnail.ts'), thumbnailExample);
  await writeFile(
    join(workspace, 'src/button.ts'),
    buttonExample + '\nhtml`<x-not-installed></x-not-installed>`;\n'
  );
  const {installInheritedStatics, actionExample, mapsExample} = await import(
    join(repository, 'tests/helpers/inherited-statics.ts')
  );
  await installInheritedStatics(join(workspace, 'node_modules'), helper);
  await writeFile(join(workspace, 'src/action.ts'), actionExample);
  await writeFile(join(workspace, 'src/maps.ts'), mapsExample);
  await assertBlockMap(target);
  const markup = await readFile(join(app, 'view.ts'), 'utf8');
  await writeFile(
    join(workspace, 'src/metadata.ts'),
    markup.replace('`;', bundledBindings + '\n`;')
  );
  await rm(build, {recursive: true, force: true});
  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        plugins: [
          {name: 'ts7-lit-analyzer', rules: {'no-unknown-tag-name': [2]}},
        ],
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
      },
      include: ['src/*.ts'],
    })
  );

  return workspace;
}

async function verifyInstalled(archive: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const native = await nativePreview();
  ensureLitFixture();
  const root = await mkdtemp(join(tmpdir(), 'lit-installed-'));
  const original = process.cwd();
  try {
    const workspace = await fixture(root);
    const sdkModules = join(root, 'sdk/node_modules');
    const sdk = join(sdkModules, 'typescript');
    const source = await copyPackage(
      join(repository, 'node_modules/typescript'),
      sdk
    );
    const platformPackage =
      '@typescript/typescript-' + process.platform + '-' + process.arch;
    await copyPackage(
      join(dirname(source), platformPackage),
      join(sdkModules, platformPackage)
    );
    const driver = join(root, 'driver');
    await mkdir(driver);
    await writeFile(
      join(driver, 'package.json'),
      JSON.stringify({
        name: 'installed-vsix-driver',
        type: 'module',
        publisher: 'ts7-lit-analyzer',
        version: '0.0.0',
        engines: {vscode: '^1.140.0'},
      })
    );
    const tests = join(driver, 'installed.ts');
    await copyFile(
      join(extensionRoot, 'test/packaging/installed-driver.ts'),
      tests
    );
    await copyFile(
      join(extensionRoot, 'test/helpers/verify-actions.ts'),
      join(driver, 'verify-actions.ts')
    );
    const product = join(root, 'product.vsix');
    await copyFile(archive, product);
    signal.throwIfAborted();
    const flags = await installExtensions(root, native, product);
    await configure(join(root, 'profile'), sdk);
    await assertContained(workspace);
    await assertContained(join(root, 'sdk'));
    await assertContained(join(root, 'extensions'));
    process.chdir(root);
    for (const disconnected of [true, false]) {
      const initial = join(root, 'initial');
      if (disconnected) {
        await configure(initial);
      }
      signal.throwIfAborted();
      await runTests({
        ...testHost(native.executable, [
          workspace,
          ...flags.map((flag) =>
            disconnected && flag.startsWith('--user-data-dir=')
              ? '--user-data-dir=' + initial
              : flag
          ),
        ]),
        extensionDevelopmentPath: driver,
        extensionTestsPath: tests,
        extensionTestsEnv: {
          LIT_SYNTAX_ONLY: disconnected ? '1' : '0',
          NODE_PATH: '',
          NODE_OPTIONS: '',
          INIT_CWD: root,
          PWD: root,
        },
      });
    }
    const {verifyReload} = await import('../../e2e/reload.js');
    await verifyReload(root, native.executable, signal);
  } finally {
    process.chdir(original);
    await releaseDesktopRoot(root);
  }
}

if (import.meta.main) {
  const {name, version} = JSON.parse(
    await readFile(join(extensionRoot, 'package.json'), 'utf8')
  );
  const archive =
    process.argv[2] ?? join(extensionRoot, 'dist', `${name}-${version}.vsix`);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (process.env.LIT_DESKTOP_ROOT) process.once('SIGTERM', cancel);
  try {
    await verifyInstalled(
      resolve(process.env.LIT_DESKTOP_CWD ?? process.cwd(), archive),
      controller.signal
    );
  } finally {
    process.off('SIGTERM', cancel);
  }
}
