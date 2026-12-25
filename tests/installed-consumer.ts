import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {
  link,
  stat,
  symlink,
  readlink,
  readdir,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const workspaceRoot = fileURLToPath(new URL('../', import.meta.url));
const packageNames = [
  'analyzer-core',
  'cem-analyzer-ts7',
  'analyzer-cli',
  'vscode-extension',
];

const temporaryDirectory = await mkdtemp(join(tmpdir(), 'ts7-lit-pack-'));
try {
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
  const cssRequire = createRequire(
    coreRequire.resolve('vscode-css-languageservice')
  );
  const productionDependencies = {
    commander: cliRequire,
    'jsonc-parser': coreRequire,
    '@jridgewell/sourcemap-codec': extensionRequire,
    semver: extensionRequire,
    'custom-elements-manifest': discoveryRequire,
    parse5: coreRequire,
    'vscode-css-languageservice': coreRequire,
    'vscode-languageserver-textdocument': coreRequire,
    'vscode-languageserver-types': cssRequire,
    '@vscode/l10n': cssRequire,
    'vscode-uri': cssRequire,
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
    // These are already published files. Repacking through npm can invoke
    // package-specific build steps that require the unpublished source tree.
    const directory = dirname(dependencyManifest);
    const archive = join(
      archiveDirectory,
      'dependency-' + archives.length + '.tgz'
    );
    execFileSync('tar', [
      '-czf',
      archive,
      '--exclude=node_modules',
      '-C',
      dirname(directory),
      basename(directory),
    ]);
    archives.push(archive);
  }

  execFileSync(
    'npm',
    [
      'install',
      '--offline',
      '--cache',
      join(temporaryDirectory, 'npm-cache'),
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...archives,
    ],
    {cwd: consumerDirectory, encoding: 'utf8'}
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

  const settingsClient = join(consumerDirectory, 'settings.mts');
  await writeFile(
    settingsClient,
    `import type {RuleLevel} from '@ts7-lit-analyzer/analyzer-core';
import {ruleLevel} from '@ts7-lit-analyzer/analyzer-core/project-settings';

const id = 'no-unknown-event';
const scalars = new Map<string, number | boolean>([
  ['0', 0], ['1', 1], ['2', 2], ['true', true], ['false', false],
]);

export function migrated(token: string): RuleLevel {
  return ruleLevel(id, scalars.get(token) ?? token);
}

export function previous(input: unknown): RuleLevel {
  // @ts-expect-error The public validator no longer has a host switch.
  return ruleLevel(id, input, true);
}

export {ruleLevel};`
  );

  const typecheck = spawnSync(
    process.execPath,
    [
      join(consumerDirectory, 'node_modules/.bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'NodeNext',
      '--skipLibCheck',
      settingsClient,
    ],
    {cwd: consumerDirectory, encoding: 'utf8'}
  );

  assert.ifError(typecheck.error);
  assert.equal(typecheck.status, 0, typecheck.stdout + typecheck.stderr);
  const settings = await import(pathToFileURL(settingsClient).href);
  const invalidLevel = /Invalid level for rules\.no-unknown-event/;
  for (const [value, level] of [
    [false, 'off'],
    [0, 'off'],
    [true, 'warn'],
    [1, 'warn'],
    [2, 'error'],
  ] as const) {
    const token = String(value);
    assert.equal(settings.migrated(token), level);
    assert.equal(settings.ruleLevel('no-unknown-event', [value]), level);
    for (const input of [token, [token]]) {
      assert.throws(
        () => settings.ruleLevel('no-unknown-event', input),
        invalidLevel
      );

      assert.throws(() => settings.previous(input), invalidLevel);
    }
  }

  const probe = join(consumerDirectory, 'embedded.mjs');
  await writeFile(
    probe,
    "export * from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';"
  );
  const embedded = await import(pathToFileURL(probe).href);
  assert.equal(typeof embedded.createEmbeddedDiscovery, 'function');
  assert.equal(typeof embedded.hasExposedErrorType, 'function');
  assert.equal(typeof embedded.isResolvedSetterType, 'function');
  assert.equal(typeof embedded.isResolvedWriteType, 'function');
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
  assert.ok(!('hasExposedErrorType' in discoveryPackage));
  assert.ok(!('isResolvedSetterType' in discoveryPackage));
  assert.ok(!('isResolvedWriteType' in discoveryPackage));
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
  const {isMarkupCompletionName} = corePackage;
  assert.equal(isMarkupCompletionName('élève_1.ready'), true);
  assert.equal(isMarkupCompletionName('@ready'), false);
  assert.equal(isMarkupCompletionName('é', 'initial'), true);
  assert.equal(isMarkupCompletionName('.', 'initial'), false);
  assert.equal(isMarkupCompletionName('.item_1', 'continuation'), true);
  assert.equal(isMarkupCompletionName(' ', 'continuation'), false);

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
  assert.match(
    valid.stdout,
    /✔ 0 problems \(0 errors, 0 warnings\)\nChecked 1 file\. 0 affected files\./
  );
  const invalid = runCli('invalid.ts', '--no-color');
  assert.equal(invalid.status, 1, invalid.stdout);
  assert.match(
    invalid.stdout,
    /Errors\n\ninvalid\.ts\n  3:19–3:24.*no-incompatible-type-binding/
  );
  assert.match(
    invalid.stdout,
    /✖ 1 problem \(1 error, 0 warnings\)\nChecked 1 file\. 1 affected file\./
  );
  const eventFile = 'event.ts';
  await writeFile(
    join(consumerDirectory, eventFile),
    prelude + '\nhtml`<button @mystery=${() => {}}>Test</button>`;'
  );

  for (const [value, level] of [
    ['0', 'off'],
    ['false', 'off'],
    ['1', 'warning'],
    ['true', 'warning'],
    ['2', 'error'],
  ]) {
    const report = runCli(
      eventFile,
      '--format',
      'list',
      '--no-color',
      '--rules.no-unknown-event',
      value
    );

    assert.equal(report.status, level === 'error' ? 1 : 0, report.stdout);
    if (level === 'off') {
      assert.doesNotMatch(report.stdout, /no-unknown-event/);
    } else {
      assert.ok(
        report.stdout.includes('  ' + level + "  Unknown event 'mystery'"),
        report.stdout
      );
      assert.match(report.stdout, /no-unknown-event/);
    }
  }

  const root = consumerDirectory;
  const config = join(root, 'tsconfig.json');
  const shared = join(root, 'shared.json');
  const older = join(root, 'older.json');
  const dataFile = join(root, 'names.json');
  const first = join(root, 'a.ts');
  const last = join(root, 'z.ts');
  const pluginDir = join(root, 'node_modules', 'inert-plugin');
  await mkdir(pluginDir);
  await writeFile(
    join(pluginDir, 'index.js'),
    "require('node:fs').writeFileSync(__dirname+'/loaded','loaded');"
  );
  const options = {
    name: 'ts7-lit-analyzer',
    htmlTemplateTags: ['view'],
    customHtmlData: './names.json',
    rules: {'no-incompatible-type-binding': 'warn'},
  };
  await writeFile(
    older,
    JSON.stringify({
      compilerOptions: {plugins: [{name: 'ts7-lit-analyzer', disable: true}]},
    })
  );
  await writeFile(
    shared,
    '// inherited\n' +
      JSON.stringify({
        extends: './older',
        compilerOptions: {plugins: [{name: 'inert-plugin'}, options]},
      })
  );
  await writeFile(
    config,
    JSON.stringify({extends: './shared', include: ['*.ts']})
  );
  await writeFile(
    dataFile,
    JSON.stringify({
      version: 1.1,
      tags: [
        {
          name: 'button',
          attributes: [{name: 'tone', values: [{name: 'dark'}]}],
        },
      ],
    })
  );
  const source = prelude + '\r\nview`🙂<button tone="other"></button>`;';
  await writeFile(first, source);
  await writeFile(last, source);
  const args = [
    '--max-warnings',
    '0',
    '--fail-fast',
    '--fail-on-incomplete',
    '--format',
    'list',
    'a.ts',
    'z.ts',
  ];
  const direct = await corePackage.createRegistrySession({
    mode: 'consumer',
    eagerness: 'lazy',
    configFileName: config,
    currentDirectory: root,
  });
  try {
    const result = await corePackage
      .createTemplateAnalysisSession(direct, {
        htmlTemplateTags: options.htmlTemplateTags,
        rules: options.rules,
        htmlData: [
          {tag: 'button', attributes: [{name: 'tone', values: ['dark']}]},
        ],
      })
      .analyzeFile(first);
    assert.deepEqual(result.issues, []);
    assert.equal(result.diagnostics.length, 1);
    const diagnostic = result.diagnostics[0];
    assert.equal(diagnostic.source, 'no-incompatible-type-binding');
    assert.equal(diagnostic.severity, 'warning');
    assert.equal(diagnostic.range.start, source.indexOf('tone'));
    const check = runCli(...args, '--no-color');
    assert.equal(check.status, 1);
    assert.ok(check.stdout.includes(diagnostic.message));
    assert.match(
      check.stdout,
      /a.ts:3:16–3:20.*warning.*no-incompatible-type-binding/
    );
    assert.match(check.stdout, /Checked 1 of 2/);
    const out = join(root, 'ci.txt');
    await writeFile(out, 'old');
    const saved = runCli(...args, '--out-file', out);
    assert.equal(saved.stdout, '');
    assert.equal(saved.status, 1);
    assert.equal(await readFile(out, 'utf8'), check.stdout);
  } finally {
    await direct.dispose();
  }
  const nested = join(root, 'nested');
  await mkdir(nested);
  const runNested = (argv: string[], preload: string[] = []) =>
    spawnSync(process.execPath, [...preload, bin, '--project', '..', ...argv], {
      cwd: nested,
      encoding: 'utf8',
    });
  const nestedReport = runNested(['../a.ts', '--no-color', '--format', 'list']);
  assert.equal(nestedReport.status, 0, nestedReport.stderr);
  assert.match(
    nestedReport.stdout,
    /\.\.\/a.ts:3:16–3:20.*warning.*no-incompatible-type-binding/
  );
  assert.equal(existsSync(join(pluginDir, 'loaded')), false);
  const ci = [
    '../a.ts',
    '--max-warnings',
    '0',
    '--quiet',
    '--out-file',
    'result.md',
    '--format',
    'markdown',
    '--debug',
  ];
  const result = runNested(ci);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /profile default/);
  const saved = await readFile(join(nested, 'result.md'), 'utf8');
  assert.match(saved, /--max-warnings 0/);
  assert.match(saved, /0 errors. 1 warning/);
  assert.doesNotMatch(saved, /debug|no-incompatible-type-binding/);
  await writeFile(
    join(root, 'issue.ts'),
    prelude + '\nview`<div>${missing}</div>`;'
  );
  for (const enforce of [false, true]) {
    const args = ['../issue.ts', ...(enforce ? ['--fail-on-incomplete'] : [])];
    const summary = runNested(args);
    assert.equal(summary.status, enforce ? 1 : 0, summary.stderr);
    assert.match(summary.stdout, /· 1 incomplete\nChecked 1 file/);
    assert.ok(summary.stdout.endsWith('Use --show-incomplete for details.\n'));
    assert.doesNotMatch(summary.stdout, /binding-type-unavailable/);

    const gap = runNested([...args, '--show-incomplete']);
    assert.equal(gap.status, summary.status, gap.stderr);
    assert.match(gap.stdout, /binding-type-unavailable/);
    assert.match(gap.stdout, /· 1 incomplete/);
    assert.doesNotMatch(gap.stdout, /--show-incomplete|Incomplete coverage —/);
  }
  const injection = join(nested, 'fail-replace.mjs');
  await writeFile(
    injection,
    "import fs from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';fs.rename=async()=>{throw new Error('injected rename failure')};syncBuiltinESMExports();"
  );
  const rejected = runNested(ci, ['--import', injection]);
  assert.equal(rejected.status, 2, rejected.stderr);
  assert.match(rejected.stderr, /injected rename failure/);
  assert.equal(rejected.stdout, '');
  assert.equal(await readFile(join(nested, 'result.md'), 'utf8'), saved);
  assert.equal(
    (await readdir(nested)).some((name) => name.startsWith('.lit-')),
    false
  );
  await writeFile(
    first,
    prelude + '\nview`<style>a { wrong-ink: red }</style>`;'
  );
  const css = runCli(
    'a.ts',
    '--rules.no-invalid-css=error',
    '--format',
    'list',
    '--no-color'
  );
  assert.equal(css.status, 1, css.stderr);
  assert.match(css.stdout, /wrong-ink.*no-invalid-css/);
  await writeFile(first, source);
  const original = await readFile(shared);
  await writeFile(
    shared,
    JSON.stringify({
      compilerOptions: {plugins: [{...options, skipCssChecks: 1}]},
    })
  );
  const unsupported = runNested(ci);
  assert.equal(unsupported.status, 2);
  assert.match(unsupported.stderr, /skipCssChecks/);
  assert.equal(unsupported.stdout, '');
  assert.equal(await readFile(join(nested, 'result.md'), 'utf8'), saved);
  await writeFile(shared, original);
  const parentLink = join(temporaryDirectory, 'linked');
  await symlink(root, parentLink, 'dir');
  for (const file of [first, last, config, shared, older, dataFile]) {
    const bytes = await readFile(file);
    const hard = file + '.hard';
    const soft = file + '.link';
    await link(file, hard);
    await symlink(file, soft);
    for (const output of [
      file,
      './node_modules/../' + basename(file),
      soft,
      hard,
      join(parentLink, basename(file)),
    ]) {
      const rejected = spawnSync(
        process.execPath,
        [
          bin,
          ...args,
          '--rules.no-incompatible-type-binding=error',
          '--out-file',
          output,
        ],
        {cwd: root, encoding: 'utf8'}
      );
      assert.equal(rejected.status, 2, rejected.stderr);
      assert.equal(rejected.stdout, '');
      assert.match(rejected.stderr, /--out-file.*conflicts/);
      assert.deepEqual(await readFile(file), bytes);
      assert.equal(await readlink(soft), file);
      assert.equal((await stat(hard)).ino, (await stat(file)).ino);
    }
  }
  assert.equal(
    (await readdir(root)).some((path) => path.startsWith('.lit-')),
    false
  );
  await writeFile(config, '{"include":["*.ts"]}');
  assert.equal(runCli('valid.ts').stdout, valid.stdout);
  assert.equal(runCli('invalid.ts', '--no-color').stdout, invalid.stdout);
  for (const flag of ['--version', '--help'])
    assert.equal(
      spawnSync(process.execPath, [bin, flag], {cwd: temporaryDirectory})
        .status,
      0
    );
} finally {
  await rm(temporaryDirectory, {recursive: true, force: true});
}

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
