export interface FixtureOptions {
  manifest?: boolean | object | string;
  runtime?: boolean;
  count?: number;
  installed?: boolean;
  baseSource?: string;
  declarationMap?: boolean;
  peer?: boolean;
}
export interface ManifestReference {
  name: string;
  module?: string;
  package?: string;
}
export interface ManifestAttribute {
  name: string;
  fieldName?: string;
  inheritedFrom?: ManifestReference;
  description?: string;
}
export interface ManifestMember {
  kind: string;
  name: string;
  description?: string;
  type?: {text: string};
  attribute?: string;
}
export interface ManifestDeclaration {
  kind: string;
  name: string;
  tagName?: string;
  description?: string;
  members?: ManifestMember[];
  attributes?: ManifestAttribute[];
  superclass?: ManifestReference;
  events?: {
    name: string;
    description?: string;
    inheritedFrom?: ManifestReference;
  }[];
  cssProperties?: {
    name: string;
    description?: string;
    inheritedFrom?: ManifestReference;
  }[];
  cssParts?: {name: string; description?: string}[];
}
export interface ManifestModule {
  kind: string;
  path: string;
  declarations?: ManifestDeclaration[];
  exports?: {kind: string; name: string; declaration: ManifestReference}[];
}
export interface SampleManifest {
  schemaVersion: string;
  modules: ManifestModule[];
}
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {join, resolve} from 'node:path';

export function sampleManifest(name = 'appearance'): SampleManifest & {
  modules: [
    ManifestModule & {
      declarations: [
        ManifestDeclaration & {
          members: ManifestMember[];
          attributes: ManifestAttribute[];
        },
        ...ManifestDeclaration[],
      ];
    },
    ...ManifestModule[],
  ];
} {
  return {
    schemaVersion: '1.0.0',
    modules: [
      {
        kind: 'javascript-module',
        path: 'dist/base.js',
        declarations: [
          {
            kind: 'class',
            name: 'Base',
            members: [
              {
                kind: 'field',
                name: 'variant',
                description: 'Display mode',
                type: {text: 'never'},
              },
            ],
            attributes: [{name, fieldName: 'variant'}],
          },
        ],
      },
    ],
  };
}
export const base = readFileSync(
  join(
    import.meta.dirname,
    '../fixtures/reference/packages/metadata/src/base.ts'
  ),
  'utf8'
).trimEnd();
const cards = readFileSync(
  join(
    import.meta.dirname,
    '../fixtures/reference/packages/metadata/src/cards.ts'
  ),
  'utf8'
).trimEnd();

export async function fixture(
  root: string,
  {
    manifest = false,
    runtime = true,
    count = 1,
    installed = false,
    baseSource = base,
    declarationMap = false,
    peer = false,
  }: FixtureOptions = {}
) {
  const pkg = join(root, 'library');
  const app = join(root, 'consumer');
  const deps = join(root, 'node_modules');
  await Promise.all(
    [pkg, app, deps].map((dir) => mkdir(dir, {recursive: true}))
  );
  await symlink(
    resolve(import.meta.dirname, '../fixtures/reference/node_modules/lit'),
    join(deps, 'lit'),
    'dir'
  );
  if (!installed) await symlink(pkg, join(deps, 'metadata-kit'), 'dir');
  const write = (dir: string, file: string, value: unknown) =>
    writeFile(
      join(dir, file),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  await write(pkg, 'package.json', {
    name: 'metadata-kit',
    type: 'module',
    ...(manifest ? {customElements: './custom-elements.json'} : {}),
    exports: {
      '.': {types: './dist/index.d.ts', default: './dist/index.js'},
      './cards': {types: './dist/cards.d.ts', default: './dist/cards.js'},
    },
  });
  const src = declarationMap ? join(pkg, 'src') : pkg;
  await mkdir(src, {recursive: true});
  await write(src, 'base.ts', baseSource);
  await write(src, 'cards.ts', cards);
  await write(
    src,
    'extra.ts',
    `import {Base} from './base.js';
export class Reexported extends Base {}
declare global { interface HTMLElementTagNameMap { 'x-reexport': Reexported; } }
customElements.define('x-reexport', Reexported);
`
  );
  await write(
    src,
    'index.ts',
    "export {Reexported as PublicCard} from './extra.js';"
  );
  if (peer) {
    await write(
      src,
      'peer.ts',
      `export class Peer extends HTMLElement {
  label = '';
}
declare global { interface HTMLElementTagNameMap { 'x-peer': Peer; } }
customElements.define('x-peer', Peer);
`
    );
  }

  const compilerOptions = {
    target: 'es2022',
    module: 'nodenext',
    strict: true,
    skipLibCheck: true,
    types: [],
  };
  await write(pkg, 'tsconfig.json', {
    compilerOptions: {
      ...compilerOptions,
      experimentalDecorators: true,
      useDefineForClassFields: false,
      declaration: true,
      declarationMap,
      rootDir: declarationMap ? 'src' : '.',
      outDir: 'dist',
    },
    files: ['index.ts', 'cards.ts', ...(peer ? ['peer.ts'] : [])].map((name) =>
      declarationMap ? 'src/' + name : name
    ),
  });
  execFileSync(
    process.execPath,
    [
      resolve(import.meta.dirname, '../../node_modules/typescript/bin/tsc'),
      '-p',
      pkg,
    ],
    {stdio: 'inherit'}
  );
  const artifact = (file: string) => readFile(join(pkg, 'dist', file), 'utf8');
  if (baseSource === base)
    assert.match(
      await artifact('base.js'),
      /property\(\{ type: String, attribute: 'appearance' \}\)/
    );
  if (baseSource === base)
    assert.doesNotMatch(await artifact('base.d.ts'), /appearance/);
  assert.match(await artifact('cards.d.ts'), /Ctor<Extra> & typeof Base/);
  if (!runtime) {
    for (const name of ['index', 'base', 'extra', 'cards'])
      await rm(join(pkg, 'dist', name + '.js'));
  }
  if (manifest)
    await write(
      pkg,
      'custom-elements.json',
      manifest === true ? sampleManifest() : manifest
    );
  if (peer) {
    const target = join(deps, 'metadata-peer');
    const output = join(target, 'dist');
    await mkdir(output, {recursive: true});
    await write(target, 'package.json', {
      name: 'metadata-peer',
      type: 'module',
      exports: {'.': {types: './dist/peer.d.ts', default: './dist/peer.js'}},
    });
    for (const suffix of [
      '.d.ts',
      ...(runtime ? ['.js'] : []),
      ...(declarationMap ? ['.d.ts.map'] : []),
    ]) {
      const file = 'peer' + suffix;
      await copyFile(join(pkg, 'dist', file), join(output, file));
    }

    if (declarationMap) {
      await mkdir(join(target, 'src'));
      await copyFile(join(src, 'peer.ts'), join(target, 'src/peer.ts'));
    }
  }

  const files = Array.from({length: count}, (_, i) =>
    i ? 'view' + i + '.ts' : 'view.ts'
  );
  await write(app, 'package.json', {type: 'module'});
  await write(app, 'tsconfig.json', {compilerOptions, files});
  for (const file of files)
    await write(
      app,
      file,
      [
        ...(peer ? ["import 'metadata-peer';"] : []),
        "import {html} from 'lit';",
        "import {Direct, Mixed} from 'metadata-kit/cards';",
        "import {PublicCard} from 'metadata-kit';",
        'export const entries = [Direct, Mixed, PublicCard];',
        'export const view = html`',
        ...(peer ? ['<x-peer .label=${"text"}></x-peer>'] : []),
        ...['x-direct', 'x-mixed', 'x-reexport', 'x-documented'].map(
          (tag) =>
            `<${tag} .variant=\${"bad"} appearance="compact"></${tag}><${tag} app></${tag}>`
        ),
        '`;',
      ].join('\n')
    );
  if (installed) await rename(pkg, join(deps, 'metadata-kit'));
  return app;
}

export const baseSpecifier = '@demo/base-kit/components/base.js';

/** Repackage the compiler's own helper and class in the supported bundled form. */
export async function bundleBase(js: string) {
  const body = await readFile(js, 'utf8');
  const match =
    /^var __decorate = .*?function (\(decorators,[\s\S]*?\n\});\n/.exec(body);
  assert.ok(match);
  const helper = resolve(js, '../../helpers/decorate.js');
  await mkdir(resolve(helper, '..'), {recursive: true});
  await writeFile(
    helper,
    [
      '//#region runtime',
      'function __decorate' + match[1],
      '//#endregion',
      'export { __decorate as default };',
    ].join('\n')
  );
  const bundled = body
    .slice(match[0].length)
    .replace(
      'export class Base ',
      'var _Base;\nvar Base = (_Base = class Base '
    )
    .replace(
      '\n}\n__decorate(',
      '\n}, _Base.styles = [LitElement.styles], _Base);\n__decorate('
    )
    .replaceAll('__decorate(', 'apply(');
  assert.ok(bundled.includes('_Base.styles'));
  await writeFile(
    js,
    "import apply from '../helpers/decorate.js';\n" +
      bundled +
      'export { Base };\n'
  );
  return helper;
}

/** Move the compiled base behind a second package's public export. */
export async function separateBase(pkg: string, dependencies: string) {
  const target = join(dependencies, '@demo/base-kit');
  const dist = join(target, 'dist');
  await mkdir(dist, {recursive: true});
  await writeFile(
    join(target, 'package.json'),
    JSON.stringify({
      name: '@demo/base-kit',
      version: '1.0.0',
      type: 'module',
      customElements: './custom-elements.json',
      exports: {
        './components/base.js': {
          types: './dist/base.d.ts',
          default: './dist/base.js',
        },
      },
    })
  );
  for (const suffix of ['.d.ts', '.js']) {
    await rename(
      join(pkg, 'dist', 'base' + suffix),
      join(dist, 'base' + suffix)
    );
    for (const module of ['cards', 'extra']) {
      const file = join(pkg, 'dist', module + suffix);
      await writeFile(
        file,
        (await readFile(file, 'utf8')).replaceAll('./base.js', baseSpecifier)
      );
    }
  }
  const manifest = join(target, 'custom-elements.json');
  await rename(join(pkg, 'custom-elements.json'), manifest);
  await writeFile(
    join(pkg, 'custom-elements.json'),
    JSON.stringify({
      schemaVersion: '1.0.0',
      modules: [
        {
          kind: 'javascript-module',
          path: 'dist/cards.js',
          declarations: [
            {
              kind: 'class',
              name: 'Direct',
              tagName: 'x-direct',
              members: [],
              superclass: {name: 'Base', package: baseSpecifier},
            },
          ],
        },
      ],
    })
  );
  return {
    target,
    manifest,
    js: join(dist, 'base.js'),
    declaration: join(dist, 'base.d.ts'),
  };
}
