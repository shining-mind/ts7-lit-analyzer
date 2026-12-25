import assert from 'node:assert/strict';

import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {
  runSourceTests,
  nativePreview,
  releaseDesktopRoot,
  testHost,
  repository,
  extensionRoot,
  configure,
  installExtensions,
  ensureLitFixture,
} from '../test/helpers/native-preview.js';

const markup = process.argv.includes('--markup');
const matrix = process.argv.includes('--matrix');
const consumers = matrix || process.argv.includes('--consumers');
const isolation = process.argv.includes('--isolation');
const selective = isolation || process.argv.includes('--selective');
const providers =
  markup || consumers || selective || process.argv.includes('--providers');
const native = await nativePreview();
ensureLitFixture();
const sdk = join(repository, 'node_modules/typescript');
const root = await mkdtemp(join(tmpdir(), 'lit-native-probe-'));
// The caller can own the saved project and diagnostic report after the host exits.
const target =
  providers && !consumers && !selective && process.argv[3]
    ? resolve(process.env.LIT_DESKTOP_CWD ?? process.cwd(), process.argv[3])
    : join(root, 'workspace');
// Keep macOS from coalescing creation at the test path with the first edit.
const workspace = selective || consumers ? join(root, 'prepared') : target;
const second = join(root, 'second');
const folders = join(root, 'routing.code-workspace');
const driver = join(root, 'driver');
const extensionsFlag = `--extensions-dir=${join(root, 'extensions')}`;
const profile = join(root, 'profile');
try {
  await mkdir(join(profile, 'User'), {recursive: true});
  await mkdir(workspace);
  await mkdir(driver);
  await mkdir(second);
  await mkdir(join(workspace, 'lib'));
  await writeFile(
    folders,
    JSON.stringify({
      folders: [{path: target}, {path: 'second'}],
    })
  );
  await writeFile(join(workspace, 'shared.ts'), 'export const shared = true;');
  await writeFile(join(workspace, 'loose.ts'), 'export const loose = true;');
  await writeFile(
    join(workspace, 'lib/tsconfig.json'),
    JSON.stringify({
      compilerOptions: {composite: true},
      files: ['element.ts'],
    })
  );
  await writeFile(
    join(workspace, 'lib/element.ts'),
    "export class Reference extends HTMLElement { value = 1; }\ncustomElements.define('x-reference', Reference);\n"
  );
  await writeFile(
    join(second, 'tsconfig.json'),
    JSON.stringify({
      files: ['other.ts', '../workspace/shared.ts'],
      references: [{path: '../workspace/lib'}],
    })
  );
  await writeFile(
    join(second, 'other.ts'),
    "import '../workspace/lib/element.js';\n"
  );
  await mkdir(join(workspace, 'node_modules'));
  await symlink(
    join(repository, 'tests/fixtures/reference/node_modules/lit'),
    join(workspace, 'node_modules/lit'),
    'dir'
  );
  await writeFile(
    join(driver, 'package.json'),
    JSON.stringify({
      name: 'lit-connection-probe',
      publisher: 'ts7-lit-analyzer',
      version: '0.0.0',
      engines: {vscode: '^1.140.0'},
    })
  );
  await writeFile(
    join(workspace, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ESNext',
        module: 'NodeNext',
        types: [],
      },
      files: ['app.ts', 'counter.ts', 'shared.ts', 'response.ts'],
    })
  );
  await writeFile(
    join(workspace, 'counter.ts'),
    "export class Counter extends HTMLElement { declare count: number }\ncustomElements.define('x-counter',Counter);\n"
  );
  await writeFile(
    join(workspace, 'app.ts'),
    "import {html} from 'lit';\nimport type {Counter} from './counter.js';\ndeclare const counter: Counter;\nhtml`<x-counter .count=${'bad'}></x-counter>`;\ncounter.count = 'bad';\n"
  );
  if (!providers) {
    // Bound NodeNext package lookup to each project. Otherwise the Linux
    // server can register a watcher for the whole temporary directory.
    for (const folder of [workspace, second]) {
      await writeFile(join(folder, 'package.json'), '{"type":"commonjs"}');
    }

    await writeFile(
      join(workspace, 'response.ts'),
      "import './unopened.js';\nexport const version = 1;"
    );
    await writeFile(
      join(workspace, 'unopened.ts'),
      'export const original = true;'
    );
  }

  if (providers) {
    const {createFixture} = await import('../test/helpers/provider-fixture.js');
    await createFixture(workspace);
    if (markup) {
      const {markupFixture} = await import('../test/helpers/markup-fixture.js');
      await markupFixture(workspace);
    }
    if (consumers) {
      const declarations = matrix
        ? [
            "export class Late extends HTMLElement {declare extra: string;} customElements.define('x-late',Late);",
          ]
        : [];
      for (let index = 0; index < 4; index++) {
        declarations.push(
          `export class Item${index} extends HTMLElement {declare count: 1;}\ncustomElements.define('x-item-${index}',Item${index});`
        );
        await writeFile(
          join(workspace, `item${index}.ts`),
          [
            "import {html} from 'lit';",
            "import './lib/element.js';",
            'html`<x-item-' +
              index +
              " .count=${'bad" +
              index +
              "'}></x-item-" +
              index +
              '>`;',
            'html`<x-item-' + index + ' .co`;',
            ...(matrix && index === 0 ? ['html`<x-late .ex`;'] : []),
          ].join('\n')
        );
      }
      await writeFile(
        join(workspace, 'lib/element.ts'),
        declarations.join('\n')
      );
      await rename(workspace, target);
    }
    if (selective) {
      const consumer = join(workspace, 'redirect');
      const router = join(consumer, 'node_modules', '@test', 'router');
      await mkdir(join(router, 'dist'), {recursive: true});
      await writeFile(
        join(router, 'package.json'),
        JSON.stringify({
          name: '@test/router',
          version: '1.0.0',
          exports: {
            './choice.js': './dist/left.js',
            './a.js': './dist/left.js',
            './b.js': './dist/right.js',
          },
        })
      );
      await writeFile(join(router, 'dist/package.json'), '{}');
      for (const field of ['left', 'right']) {
        await writeFile(
          join(router, 'dist', field + '.d.ts'),
          'export declare class Side extends HTMLElement { ' +
            field +
            ': number }'
        );
      }
      await writeFile(
        join(consumer, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            module: 'NodeNext',
            target: 'ESNext',
            types: [],
          },
          files: ['app.ts'],
        })
      );
      await writeFile(
        join(consumer, 'app.ts'),
        [
          "import {html} from 'lit';",
          "import '@test/router/a.js'; import '@test/router/b.js';",
          "import {Side} from '@test/router/choice.js';",
          "customElements.define('x-choice',Side);",
          'html`<x-choice .></x-choice>`;',
        ].join('\n')
      );
      const observer = join(workspace, 'observer');
      await mkdir(observer);
      await writeFile(join(observer, 'index.ts'), 'export {};');
      await writeFile(
        join(observer, 'tsconfig.json'),
        JSON.stringify({include: ['index.ts', '../new-registration.ts']})
      );
      const registration = join(workspace, 'registration.ts');
      await writeFile(
        registration,
        (await readFile(registration, 'utf8')).replace(
          'readOnly = false',
          'declare readOnly: SharedFlag'
        )
      );
      await writeFile(
        join(workspace, 'global.d.ts'),
        'type SharedFlag = boolean;'
      );
      for (const name of ['app.ts', 'intervals/consumer.ts']) {
        const path = join(workspace, name);
        await writeFile(
          path,
          (await readFile(path, 'utf8')) + '\nhtml`<x-counter .co`;\n'
        );
      }
      await rename(workspace, target);
    }
  }
  await installExtensions(root, native);
  const sdks =
    providers || process.argv.includes('--workspace')
      ? [false]
      : process.argv.includes('--bundled')
        ? [true]
        : [true, false];
  for (const bundled of sdks) {
    const userData = bundled ? join(root, 'bundled') : profile;
    const settingsPath = await configure(userData, bundled ? undefined : sdk);
    if (markup) {
      const settings = JSON.parse(await readFile(settingsPath, 'utf8'));
      await writeFile(
        settingsPath,
        JSON.stringify({
          ...settings,
          'editor.wordBasedSuggestions': 'off',
          'editor.suggestSelection': 'first',
          'editor.quickSuggestions': {
            comments: 'off',
            strings: 'off',
            other: 'off',
          },
        })
      );
    }
    const before = await readFile(settingsPath, 'utf8');
    await runSourceTests({
      ...testHost(native.executable, [
        folders,
        `--user-data-dir=${userData}`,
        extensionsFlag,
      ]),
      extensionDevelopmentPath: providers ? extensionRoot : driver,
      extensionTestsPath: join(
        import.meta.dirname,
        markup
          ? 'markup.ts'
          : consumers
            ? '../../../tests/performance/editor/consumers.ts'
            : selective
              ? 'selective.ts'
              : providers
                ? 'providers.ts'
                : 'probe.ts'
      ),
      extensionTestsEnv: {
        ...(consumers
          ? {
              LIT_SELECTION: process.argv[3],
              LIT_MATRIX: matrix ? '1' : '0',
              LIT_REPORT: process.argv[4] ?? '',
              TS_API_TIMING_DIR: process.env.TS_API_TIMING_DIR ?? '',
            }
          : {}),
        LIT_ISOLATION: isolation ? '1' : '0',
        LIT_SELECTIVE_BASELINE:
          selective && process.argv.includes('--baseline') ? '1' : '0',
        LIT_PROBE_BUNDLED: bundled ? '1' : '0',
        ...(!providers && !bundled ? {TS_API_TIMING_DIR: root} : {}),
      },
    });
    if (providers)
      assert.equal(
        await readFile(settingsPath, 'utf8'),
        before,
        'User settings changed'
      );
  }
} finally {
  await releaseDesktopRoot(root);
}
