import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  configure,
  extensionRoot,
  installExtensions,
  nativePreview,
  repository,
  testHost,
} from '../../../packages/vscode-extension/.test-dist/helpers/native-preview.js';

const {runTests} = createRequire(join(extensionRoot, 'package.json'))(
  '@vscode/test-electron'
);
const native = await nativePreview();
assert.ok(
  process.env.LIT_LEGACY_EXTENSION,
  'Set LIT_LEGACY_EXTENSION to the unpacked lit-plugin directory'
);
const legacy = resolve(process.env.LIT_LEGACY_EXTENSION);
const manifest = JSON.parse(
  await readFile(join(legacy, 'package.json'), 'utf8')
);
assert.equal(manifest.publisher + '.' + manifest.name, 'runem.lit-plugin');
const root = await mkdtemp(join(tmpdir(), 'lit-comparison-'));
const workspace = join(root, 'project');
const sdk = join(repository, 'node_modules/typescript');
const fixture = join(repository, 'tests/fixtures/webcomponents/node_modules');
const driver = join(root, 'driver');

async function prepare() {
  await mkdir(join(workspace, 'node_modules'), {recursive: true});
  await symlink(sdk, join(workspace, 'node_modules/typescript'));
  for (const name of ['lit', '@material']) {
    await symlink(join(fixture, name), join(workspace, 'node_modules', name));
  }

  await mkdir(driver);
  await writeFile(
    join(driver, 'package.json'),
    JSON.stringify({
      name: 'lit-control',
      publisher: 'ts7-lit-analyzer',
      version: '0.0.0',
      engines: {vscode: '^1.140.0'},
    })
  );
  await writeFile(join(workspace, 'package.json'), '{"type":"module"}');
  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'NodeNext',
        skipLibCheck: true,
        types: [],
      },
    })
  );
  await writeFile(
    join(workspace, 'example.ts'),
    [
      "import {html} from 'lit';",
      '',
      'class CounterElement extends HTMLElement {',
      '  count = 1;',
      '}',
      "customElements.define('counter-element', CounterElement);",
      '',
      "html`<counter-element .count=${'bad'}></counter-element>`;",
    ].join('\n')
  );
  await writeFile(
    join(workspace, 'buttons.ts'),
    [
      "import {html} from 'lit';",
      "import '@material/web/button/filled-button.js';",
      'const itemId = 42;',
      'const pendingRequests = 2;',
      'html`<md-filled-button .value=${itemId}></md-filled-button>`;',
      'html`<md-filled-button ?soft-disabled=${pendingRequests}></md-filled-button>`;',
      'html`<md-filled-button .value=${String(itemId)} ?soft-disabled=${pendingRequests > 0}></md-filled-button>`;',
      'html`<md-filled-button .href=${itemId}></md-filled-button>`;',
      "const button = document.createElement('md-filled-button');",
      'button.value = itemId;',
    ].join('\n')
  );
}

async function measure(mode) {
  const useNative = mode === 'ts7' || mode === 'control';
  const dir = join(root, mode);
  const profile = join(dir, 'profile');
  await mkdir(dir);
  const flags = useNative
    ? await installExtensions(dir, native)
    : [
        '--user-data-dir=' + profile,
        '--extensions-dir=' + join(dir, 'extensions'),
      ];
  const settings = await configure(profile, useNative ? sdk : undefined);
  const defaults = JSON.parse(await readFile(settings, 'utf8'));
  await writeFile(
    settings,
    JSON.stringify({
      ...defaults,
      'js/ts.experimental.useTsgo': useNative,
      'editor.wordBasedSuggestions': 'off',
      'typescript.tsserver.log': 'verbose',
      'typescript.disableAutomaticTypeAcquisition': true,
      'git.enabled': false,
      'workbench.startupEditor': 'none',
    })
  );
  const result = join(dir, 'result.json');
  let development = driver;
  if (mode === 'ts7') {
    development = extensionRoot;
  } else if (mode === 'legacy') {
    development = legacy;
  }

  await runTests({
    ...testHost(native.executable, [
      workspace,
      ...flags,
      '--disable-updates',
      '--skip-welcome',
      '--skip-release-notes',
      '--new-window',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    ]),
    extensionDevelopmentPath: development,
    extensionTestsPath: join(import.meta.dirname, 'driver.mjs'),
    extensionTestsEnv: {MODE: mode, RESULT: result},
  });

  const report = JSON.parse(await readFile(result, 'utf8'));
  if (!useNative) {
    const logs = join(profile, 'logs');
    for (const file of await readdir(logs, {recursive: true})) {
      if (file.endsWith('tsserver.log')) {
        const log = await readFile(join(logs, file), 'utf8');
        report.sdk = log.match(/Version: ([\w.-]+)/)?.[1];
      }
    }
    assert.ok(report.sdk, 'Missing tsserver version');
  }
  console.log(JSON.stringify(report, null, 2));
}

try {
  await prepare();
  for (const mode of ['ts7', 'legacy', 'control', 'classic']) {
    await measure(mode);
  }
} finally {
  await rm(root, {force: true, recursive: true, maxRetries: 3});
}
