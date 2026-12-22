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
  symlink,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {runTests} from '@vscode/test-electron';
import {
  fixture,
  sampleManifest,
} from '../../../../tests/fixtures/declaration-metadata.mjs';
import {
  configure,
  ensureLitFixture,
  extensionRoot,
  installExtensions,
  nativePreview,
  repository,
  testHost,
} from '../../.test-dist/helpers/native-preview.js';

const [output, workload = 'control', mode = 'production'] =
  process.argv.slice(2);
assert.ok(output);
const verifyBarrel = output === '--verify-barrel';
const verify = output === '--verify' || verifyBarrel;
assert.ok(['control', 'material-direct', 'material-barrel'].includes(workload));
const preload = ['current', 'early', 'css'].includes(mode);
const production = mode === 'production';
assert.ok(preload || production || ['without', 'present'].includes(mode));
const variant = verify ? 'handoff' : (process.env.LIT_CEM_VARIANT ?? 'valid');
const handoff = variant === 'handoff';
assert.ok(
  [
    'valid',
    'missing',
    'malformed',
    'partial',
    'stale',
    'replaced',
    'handoff',
  ].includes(variant)
);
assert.ok(
  variant === 'valid' ||
    (workload === 'control' && (handoff ? production : mode === 'early'))
);
const native = await nativePreview();
const material = workload !== 'control';
if (material) ensureLitFixture('webcomponents');
else ensureLitFixture();

const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-cem-editor-')));
const report = verify ? join(root, 'report.json') : output;
try {
  const app = material
    ? await materialProject(root)
    : await fixture(root, {
        installed: true,
        runtime: true,
        manifest:
          preload || production ? controlManifest() : mode === 'present',
        peer: true,
      });
  const packageDirectory = join(
    root,
    'node_modules',
    material ? '@material/web' : 'metadata-kit'
  );
  if (verifyBarrel) {
    for (const extension of ['js', 'd.ts']) {
      await writeFile(
        join(packageDirectory, 'dist', 'index.' + extension),
        "export {Direct as BarrelCard, Documented as DocumentedCard} from './cards.js';\n"
      );
    }
  }
  if (variant === 'missing') {
    await rm(join(packageDirectory, 'custom-elements.json'));
  }
  const {tag, attribute, member, type, imports} = material
    ? {
        tag: 'md-filled-button',
        attribute: 'href',
        member: 'disabled',
        type: 'boolean',
        imports:
          workload === 'material-barrel'
            ? "import '@material/web/all.js';"
            : "import '@material/web/button/filled-button.js';",
      }
    : {
        tag: 'x-direct',
        attribute: 'appearance',
        member: 'variant',
        type: '"compact" | "wide"',
        imports: verifyBarrel
          ? "import {BarrelCard} from 'metadata-kit'; void BarrelCard;"
          : "import {Direct} from 'metadata-kit/cards'; void Direct;",
      };
  const prefix = attribute.slice(0, 3);
  for (const [file, value] of [
    ['view.ts', 'bad'],
    ['view1.ts', 'second'],
  ]) {
    await writeFile(
      join(app, file),
      [
        "import {html} from 'lit';",
        imports,
        `export const view = html\`<${tag} .${member}=\${'${value}'}></${tag}><${tag} ${prefix}></${tag}>${handoff ? '<x-direct @opened=${() => {}}></x-direct><x-documented @catalogued=${() => {}}></x-documented>' : ''}\`;`,
        '',
      ].join('\n')
    );
  }
  await writeFile(join(app, 'unused.ts'), "import 'metadata-peer';\n");
  const configuration = join(app, 'tsconfig.json');
  const tsconfig = JSON.parse(await readFile(configuration, 'utf8'));
  tsconfig.files = ['view.ts', 'view1.ts', 'unused.ts'];
  await writeFile(configuration, JSON.stringify(tsconfig));
  const sdk = join(repository, 'node_modules/typescript');
  const flags = await installExtensions(root, native);
  const settings = await configure(join(root, 'profile'), sdk);
  await writeFile(
    settings,
    JSON.stringify({
      ...JSON.parse(await readFile(settings, 'utf8')),
      'editor.wordBasedSuggestions': 'off',
      'chat.disableAIFeatures': true,
      'workbench.startupEditor': 'none',
    })
  );
  await runTests({
    ...testHost(native.executable, [
      app,
      ...flags,
      '--disable-workspace-trust',
    ]),
    extensionDevelopmentPath:
      handoff || preload || process.env.TS_API_TIMING_DIR
        ? await experimentExtension(root)
        : extensionRoot,
    extensionTestsPath: join(import.meta.dirname, 'cem-startup-driver.mjs'),
    extensionTestsEnv: {
      LIT_CEM_REPORT: report,
      LIT_CEM_MODE: mode,
      LIT_CEM_VARIANT: variant,
      LIT_CEM_VERIFY_BARREL: verifyBarrel ? '1' : '',
      LIT_CEM_PACKAGE: packageDirectory,
      LIT_CEM_SDK: sdk,
      LIT_CEM_TARGET: JSON.stringify({tag, attribute, member, type, prefix}),
      LIT_CEM_LAUNCH: String(performance.timeOrigin + performance.now()),
      TS_API_TIMING_DIR: process.env.TS_API_TIMING_DIR ?? '',
    },
  });
} finally {
  await rm(root, {recursive: true, force: true, maxRetries: 3});
}

function controlManifest() {
  if (variant === 'malformed') return '{';
  const manifest = sampleManifest(
    handoff
      ? 'appearance-preview'
      : variant === 'stale'
        ? 'stale-alias'
        : 'appearance'
  );
  if (variant === 'partial') return manifest;
  manifest.modules.push({
    kind: 'javascript-module',
    path: 'dist/cards.js',
    declarations: [
      {
        kind: 'class',
        name: 'Direct',
        tagName: 'x-direct',
        description: 'Manifest component description.',
        superclass: {module: 'dist/base.js', name: 'Base'},
        ...(handoff && {
          events: [
            {
              name: 'unrelatedEvent',
              inheritedFrom: {module: 'dist/other.js', name: 'Base'},
            },
          ],
        }),
      },
      ...(handoff
        ? [
            {
              kind: 'class',
              name: 'Documented',
              tagName: 'x-documented',
              description: 'Event-only component description.',
              superclass: {module: 'dist/base.js', name: 'Base'},
              events: [
                {
                  name: 'catalogued',
                  description: 'A copied event.',
                  inheritedFrom: {module: 'dist/base.js', name: 'Base'},
                },
              ],
            },
          ]
        : []),
    ],
  });
  manifest.modules[0].declarations[0].cssProperties = [{name: '--card-color'}];
  if (handoff) {
    manifest.modules[0].declarations[0].events = [
      {name: 'opened', description: 'Inherited opening event.'},
    ];
    manifest.modules.push({
      kind: 'javascript-module',
      path: 'dist/other.js',
      declarations: [{kind: 'class', name: 'Base'}],
    });
  }
  if (verifyBarrel)
    manifest.modules.push({
      kind: 'javascript-module',
      path: 'dist/index.js',
      exports: [
        {
          kind: 'js',
          name: 'BarrelCard',
          declaration: {module: 'dist/cards.js', name: 'Direct'},
        },
        {
          kind: 'js',
          name: 'DocumentedCard',
          declaration: {module: 'dist/cards.js', name: 'Documented'},
        },
      ],
    });
  return manifest;
}

async function materialProject(root) {
  const app = join(root, 'consumer');
  const modules = join(root, 'node_modules');
  const target = join(modules, '@material/web');
  const source = await realpath(
    join(repository, 'tests/fixtures/webcomponents/node_modules/@material/web')
  );
  const dependencies = dirname(dirname(source));
  await mkdir(app);
  await mkdir(join(modules, '@material'), {recursive: true});
  await mkdir(join(modules, '@lit'), {recursive: true});
  await cp(source, target, {recursive: true});
  const path = join(target, 'package.json');
  const pkg = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(pkg.version, '2.5.0');
  assert.equal(pkg.customElements, 'custom-elements.json');
  if (mode === 'without') {
    await rm(join(target, pkg.customElements));
    delete pkg.customElements;
    await writeFile(path, JSON.stringify(pkg));
  }
  for (const dependency of ['lit', 'tslib', '@lit/context']) {
    await symlink(
      await realpath(join(dependencies, dependency)),
      join(modules, dependency),
      'dir'
    );
  }
  const peer = join(modules, 'metadata-peer');
  await mkdir(peer);
  await writeFile(
    join(peer, 'package.json'),
    JSON.stringify({name: 'metadata-peer', types: './index.d.ts'})
  );
  await writeFile(
    join(peer, 'index.d.ts'),
    "export declare class Peer extends HTMLElement { label: string; } declare global { interface HTMLElementTagNameMap { 'x-peer': Peer; } }\n"
  );
  await writeFile(join(app, 'package.json'), JSON.stringify({type: 'module'}));
  await writeFile(
    join(app, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ESNext',
        module: 'NodeNext',
        strict: true,
        skipLibCheck: true,
        types: [],
      },
    })
  );
  return app;
}

// Keep the experimental handoff in disposable bundles. Use identical bundles
// for all three preload arms and separate profiles for transport measurements.
async function experimentExtension(root) {
  const target = join(root, 'instrumented');
  await mkdir(join(target, 'dist'), {recursive: true});
  for (const file of await readdir(join(extensionRoot, 'dist'))) {
    if (file.endsWith('.json')) {
      await copyFile(
        join(extensionRoot, 'dist', file),
        join(target, 'dist', file)
      );
    }
  }
  const packageFile = join(extensionRoot, 'package.json');
  if (preload) {
    const pkg = JSON.parse(await readFile(packageFile, 'utf8'));
    pkg.activationEvents = pkg.activationEvents.filter(
      (event) => event !== 'onStartupFinished'
    );
    await writeFile(join(target, 'package.json'), JSON.stringify(pkg));
  } else {
    await copyFile(packageFile, join(target, 'package.json'));
  }
  const source = await readFile(join(extensionRoot, 'dist/index.js'), 'utf8');
  if (handoff) {
    const admission = 'const supplied = await acquire();';
    const discovery = 'if (first) preload.ready(first.query.bind(first));';
    const markup =
      'if (!documentation?.current()) return operation(position, input);';
    assert.ok(
      source.includes(admission) &&
        source.includes(discovery) &&
        source.includes(markup)
    );
    await writeFile(
      join(target, 'dist/index.js'),
      source
        .replace(
          admission,
          '$&\nawait globalThis.litCemHandoff?.beforeProgram();'
        )
        .replace(
          markup,
          '$&\nglobalThis.litCemHandoff?.beforeDocumentation?.();'
        )
        .replace(
          discovery,
          '$&\nawait globalThis.litCemHandoff?.beforeDiscovery();'
        )
    );
    return target;
  }
  const reader =
    /function parseManifest\(store, root, name, file, input(?:, includeExports = false)?\) \{[^]*?(?=\nfunction hintKey)/;
  const parsed = 'store.options.observe?.("parses");';
  const exposure = 'testing: {';
  assert.ok(reader.test(source) && source.includes(exposure));
  const helpers = new URL('./cem-startup-preload.mjs', import.meta.url);
  const bundle = source
    .replace(reader, (body) => {
      assert.ok(body.includes(parsed));
      return body.replace(
        parsed,
        `if (name === '${material ? '@material/web' : 'metadata-kit'}') {
          manifestProbe.reads++;
          manifestProbe.bytes += Buffer.byteLength(input.text);
          const preloaded = typeof includeExports !== 'undefined' && includeExports
            ? undefined
            : takePreloadedManifest(root, file, name, input.text);
          if (preloaded) return preloaded;
          manifestProbe.parses++;
        }
        ${parsed}`
      );
    })
    .replace(exposure, exposure + ' manifestProbe,');
  await writeFile(
    join(target, 'dist/index.js'),
    bundle +
      `\nimport {runtimeWork as manifestProbe, takePreloadedManifest} from ${JSON.stringify(helpers.href)};\n`
  );
  return target;
}
