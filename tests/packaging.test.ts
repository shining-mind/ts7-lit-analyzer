import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {test} from 'node:test';

const workspaceRoot = fileURLToPath(new URL('../', import.meta.url));
const packageNames = [
  'analyzer-core',
  'cem-analyzer-ts7',
  'analyzer-cli',
  'vscode-extension',
];

test('packed artifacts install and run in a standalone fixture', async (t) => {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'ts7-lit-pack-'));
  t.after(() => rm(temporaryDirectory, {recursive: true, force: true}));

  const archiveDirectory = join(temporaryDirectory, 'archives');
  const consumerDirectory = join(temporaryDirectory, 'consumer');
  await mkdir(archiveDirectory, {recursive: true});
  await mkdir(consumerDirectory, {recursive: true});
  await writeFile(
    join(consumerDirectory, 'package.json'),
    JSON.stringify(
      {
        name: 'ts7-lit-analyzer-standalone-fixture',
        private: true,
        type: 'module',
      },
      null,
      2
    )
  );

  const archives = packageNames.map((packageName) => {
    const output = execFileSync(
      'pnpm',
      ['pack', '--pack-destination', archiveDirectory],
      {
        cwd: join(workspaceRoot, 'packages', packageName),
        encoding: 'utf8',
      }
    );
    return output.trim().split('\n').at(-1)!;
  });

  const discoveryRequire = createRequire(
    join(workspaceRoot, 'packages/cem-analyzer-ts7/package.json')
  );
  const coreRequire = createRequire(
    join(workspaceRoot, 'packages/analyzer-core/package.json')
  );
  const parse5Require = createRequire(
    join(dirname(dirname(coreRequire.resolve('parse5'))), 'package.json')
  );
  const cliRequire = createRequire(
    join(workspaceRoot, 'packages/analyzer-cli/package.json')
  );
  const extensionRequire = createRequire(
    join(workspaceRoot, 'packages/vscode-extension/package.json')
  );
  const typeScriptRequire = createRequire(
    discoveryRequire.resolve('typescript/package.json')
  );
  const productionDependencies = {
    commander: cliRequire,
    '@jridgewell/sourcemap-codec': extensionRequire,
    semver: extensionRequire,
    'custom-elements-manifest': discoveryRequire,
    parse5: coreRequire,
    entities: parse5Require,
    typescript: discoveryRequire,
    [`@typescript/typescript-${process.platform}-${process.arch}`]:
      typeScriptRequire,
  };
  for (const [dependencyName, dependencyRequire] of Object.entries(
    productionDependencies
  )) {
    const dependencyManifest = dependencyName.startsWith('@typescript/')
      ? dependencyRequire.resolve(`${dependencyName}/package.json`)
      : findPackageManifest(dependencyRequire.resolve(dependencyName));
    const output = execFileSync(
      'pnpm',
      ['pack', '--pack-destination', archiveDirectory],
      {cwd: dirname(dependencyManifest), encoding: 'utf8'}
    );
    archives.push(output.trim().split('\n').at(-1)!);
  }

  execFileSync(
    'npm',
    [
      'install',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...archives,
    ],
    {cwd: consumerDirectory, stdio: 'pipe'}
  );

  const cliManifest = JSON.parse(
    await readFile(
      join(
        consumerDirectory,
        'node_modules/@ts7-lit-analyzer/analyzer-cli/package.json'
      ),
      'utf8'
    )
  );
  assert.equal(
    cliManifest.dependencies['@ts7-lit-analyzer/analyzer-core'],
    '0.0.0'
  );

  assert.equal(cliManifest.dependencies.commander, '14.0.3');
  assert.equal(
    cliManifest.dependencies['@commander-js/extra-typings'],
    undefined
  );
  assert.ok(
    !existsSync(
      join(consumerDirectory, 'node_modules/@commander-js/extra-typings')
    )
  );

  const coreManifest = JSON.parse(
    await readFile(
      join(
        consumerDirectory,
        'node_modules/@ts7-lit-analyzer/analyzer-core/package.json'
      ),
      'utf8'
    )
  );
  assert.equal(
    coreManifest.dependencies['@ts7-lit-analyzer/cem-analyzer-ts7'],
    '0.0.0'
  );
  assert.equal(coreManifest.dependencies['custom-elements-manifest'], '2.1.0');
  assert.equal(coreManifest.dependencies.parse5, '8.0.1');
  const probe = join(consumerDirectory, 'embedded.mjs');
  await writeFile(
    probe,
    "export * from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';"
  );
  const embedded = await import(pathToFileURL(probe).href);
  assert.equal(typeof embedded.createEmbeddedDiscovery, 'function');
  assert.equal(typeof embedded.ProjectContext, 'function');
  const serverProbe = join(consumerDirectory, 'server.mjs');
  await writeFile(
    serverProbe,
    "export * from '@ts7-lit-analyzer/analyzer-core/server';"
  );
  const server = await import(pathToFileURL(serverProbe).href);
  assert.deepEqual(Object.keys(server), [
    'ServerSynchronizationError',
    'connectToServer',
  ]);
  assert.ok(new server.ServerSynchronizationError() instanceof Error);
  assert.equal(coreManifest.exports['./editor'], undefined);
  assert.equal(coreManifest.dependencies.vscode, undefined);

  const engineManifest = JSON.parse(
    await readFile(
      join(
        consumerDirectory,
        'node_modules/@ts7-lit-analyzer/cem-analyzer-ts7/package.json'
      ),
      'utf8'
    )
  );
  assert.equal(
    coreManifest.dependencies.typescript,
    engineManifest.dependencies.typescript
  );
  assert.ok(coreManifest.dependencies.typescript);
  assert.equal(
    engineManifest.dependencies['@ts7-lit-analyzer/analyzer-core'],
    undefined
  );

  for (const packageName of packageNames) {
    const installedName =
      packageName === 'vscode-extension'
        ? 'ts7-lit-extension'
        : `@ts7-lit-analyzer/${packageName}`;
    await readFile(
      join(consumerDirectory, 'node_modules', installedName, 'package.json'),
      'utf8'
    );
  }

  const data = await readFile(
    join(
      consumerDirectory,
      'node_modules/@ts7-lit-analyzer/analyzer-core/dist/template/html-data.js'
    ),
    'utf8'
  );
  assert.match(data, /@vscode\/web-custom-data@0\.4\.13/);
  assert.match(data, /A space-separated list of the classes/);
  const extension = join(consumerDirectory, 'node_modules/ts7-lit-extension');
  for (const file of ['index.js', 'index.d.ts', 'THIRD_PARTY_NOTICES.txt']) {
    await readFile(join(extension, 'dist', file));
  }

  for (const directory of [
    '.test-dist',
    '.vscode-test',
    'src',
    'test',
    'fixtures',
  ]) {
    assert.equal(existsSync(join(extension, directory)), false, directory);
  }

  const discoveryPackage = await import(
    pathToFileURL(
      join(
        consumerDirectory,
        'node_modules/@ts7-lit-analyzer/cem-analyzer-ts7/dist/index.js'
      )
    ).href
  );
  assert.equal(discoveryPackage.cemAnalyzerTs7PackageVersion, '0.0.0');
  assert.ok(!('ProjectContext' in discoveryPackage));
  assert.ok(!('createEmbeddedDiscovery' in discoveryPackage));
  const discoverySession = await discoveryPackage.createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: ['/virtual/index.ts'],
    files: [
      {
        fileName: '/virtual/index.ts',
        text: `export class PackedElement extends HTMLElement { value: number = 0; }
customElements.define('packed-element', PackedElement);`,
      },
    ],
  });
  try {
    assert.ok(!('getTemplateBindingSemantics' in discoverySession));
    const discoveryResult = await discoverySession.collect();
    assert.equal(
      discoveryResult.components[0].declaration.members[0].type.text,
      'number'
    );
    assert.equal(
      discoveryResult.components[0].declaration.tagName,
      'packed-element'
    );
  } finally {
    await discoverySession.dispose();
  }

  const corePackage = await import(
    pathToFileURL(
      join(
        consumerDirectory,
        'node_modules/@ts7-lit-analyzer/analyzer-core/dist/index.js'
      )
    ).href
  );
  assert.equal(corePackage.analyzerPackageVersion, '0.0.0');
  const packedMarkup = [
    'export class PackedElement extends HTMLElement {',
    '  static properties={mode:{attribute:"draggable",type:String}};',
    '  declare mode: "freeze"|"move";',
    '  value:number=0;',
    '}',
    "customElements.define('packed-element', PackedElement);",
    'html`<button class="action" type="submit"></button><packed-element draggable="move"></packed-element>`;',
  ].join('\n');
  const registrySession = await corePackage.createRegistrySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    rootFiles: ['/virtual/index.ts'],
    files: [
      {
        fileName: '/virtual/index.ts',
        text: packedMarkup,
      },
    ],
  });
  try {
    assert.ok(!('getTemplateBindingSemantics' in registrySession));
    assert.ok(!('contextFor' in corePackage));
    const view = await registrySession.collect();
    const analysis = corePackage.createTemplateAnalysisSession(
      registrySession,
      {htmlTemplateTags: ['html']}
    );
    assert.deepEqual(
      (await analysis.analyzeFile('/virtual/index.ts')).diagnostics,
      []
    );
    const prefix = (name: string) => packedMarkup.indexOf(name) + name.length;
    const file = '/virtual/index.ts';
    assert.match(
      (await analysis.hover(file, prefix('<bu'))).documentation,
      /button element/
    );
    assert.match(
      (await analysis.hover(file, prefix('<button cl'))).documentation,
      /classes/
    );
    for (const [name, expected] of [
      ['type="su', ['button', 'reset', 'submit']],
      ['draggable="mo', ['freeze', 'move']],
    ] as const) {
      const values = await analysis.complete(file, prefix(name));
      assert.deepEqual(
        values.map((item: {label: string}) => item.label),
        expected
      );
    }
    const declarations = async (path: string) =>
      readFile(
        join(
          consumerDirectory,
          'node_modules/@ts7-lit-analyzer',
          path + '.d.ts'
        ),
        'utf8'
      );
    const coreExports = await declarations('analyzer-core/dist/index');
    assert.match(coreExports, /BooleanBindingCompatibility/);
    assert.match(coreExports, /EventListenerCompatibility/);
    for (const path of [
      'analyzer-core/dist/index',
      'analyzer-core/dist/session',
      'analyzer-core/dist/server/connection',
      'analyzer-core/dist/server/types',
      'analyzer-core/dist/template/analysis',
      'cem-analyzer-ts7/dist/index',
    ]) {
      assert.doesNotMatch(
        await declarations(path),
        /TemplateBindingSemantics|SnapshotAccess|ProjectContext|typescript\/async|typescript\/ast/
      );
    }
    assert.doesNotMatch(
      await declarations('cem-analyzer-ts7/dist/index'),
      /BindingCompatibility|EventListenerCompatibility|BindingValueClassification/
    );
    const packed = view.byTagName('packed-element');
    assert.equal(packed?.declaration.name, 'PackedElement');
    assert.equal(
      corePackage.findProperty(packed, 'value')?.type?.text,
      'number'
    );
  } finally {
    await registrySession.dispose();
  }

  const lazySession = await discoveryPackage.createDiscoverySession({
    mode: 'standalone',
    currentDirectory: '/virtual',
    eagerness: 'lazy',
    retentionBound: 1,
    rootFiles: ['/virtual/index.ts'],
    files: [
      {
        fileName: '/virtual/index.ts',
        text: `export class PackedElement extends HTMLElement { value: number = 0; }
customElements.define('packed-element', PackedElement);`,
      },
    ],
  });
  try {
    assert.deepEqual((await lazySession.collect()).components, []);
    const scoped = await lazySession.collectScope(['/virtual/index.ts']);
    const indexed = scoped.components[0];
    assert.equal(indexed.declaration.tagName, 'packed-element');
    assert.equal(
      indexed.analysis.complete,
      discoveryPackage.AnalysisCapability.registration
    );
    const componentId = indexed.declarationEvidence.id;
    const enriched = await lazySession.enrich([componentId]);
    assert.equal(enriched.components[0].declaration.members[0].type, undefined);
    const query = await lazySession.getMemberType(componentId, 'value');
    assert.equal(query.text, 'number');
    const materialized = await lazySession.materializeTypes();
    assert.equal(
      materialized.components[0].declaration.members[0].type.text,
      'number'
    );
    const updated = await lazySession.update([]);
    assert.ok(updated.generation > materialized.generation);
  } finally {
    await lazySession.dispose();
  }

  const bin = join(consumerDirectory, 'node_modules/.bin/ts7-lit-analyzer');
  function runCli(...args: string[]) {
    const result = spawnSync(process.execPath, [bin, ...args], {
      cwd: consumerDirectory,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.ifError(result.error);
    assert.equal(result.stderr, '');
    return result;
  }

  const version = runCli('--version');
  assert.equal(version.status, 0);
  assert.equal(version.stdout, 'ts7-lit-analyzer 0.0.0\n');

  const lit = join(consumerDirectory, 'node_modules/lit-html');
  await mkdir(lit);
  await writeFile(
    join(lit, 'package.json'),
    '{"name":"lit-html","types":"./index.d.ts"}'
  );
  await writeFile(
    join(lit, 'index.d.ts'),
    'export declare function html(parts: TemplateStringsArray, ...values: unknown[]): unknown;'
  );
  await writeFile(
    join(consumerDirectory, 'tsconfig.json'),
    '{"include":["*.ts"]}'
  );
  await writeFile(
    join(consumerDirectory, 'counter.ts'),
    "export class Counter extends HTMLElement { count = 0; }\ncustomElements.define('ui-counter', Counter);"
  );
  const prelude = "import {html} from 'lit-html';\nimport './counter.js';";

  for (const [name, expression] of [
    ['valid', '1'],
    ['invalid', "'bad'"],
  ] as const) {
    await writeFile(
      join(consumerDirectory, name + '.ts'),
      prelude +
        '\nhtml`<ui-counter .count=${' +
        expression +
        '}></ui-counter>`;'
    );
  }

  const valid = runCli('valid.ts');
  assert.equal(valid.status, 0);
  assert.match(valid.stdout, /Checked 1 file\. 0 errors/);
  const invalid = runCli('invalid.ts', '--no-color');
  assert.equal(invalid.status, 1, invalid.stdout);
  assert.match(
    invalid.stdout,
    /invalid\.ts:3:19–3:24.*no-incompatible-type-binding/
  );
  assert.match(invalid.stdout, /Checked 1 file\. 1 error/);
});

function findPackageManifest(entryPoint: string): string {
  let directory = dirname(entryPoint);
  while (true) {
    const manifest = join(directory, 'package.json');
    if (
      existsSync(manifest) &&
      JSON.parse(readFileSync(manifest, 'utf8')).name
    ) {
      return manifest;
    }
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`Cannot locate package manifest for ${entryPoint}`);
    }
    directory = parent;
  }
}
