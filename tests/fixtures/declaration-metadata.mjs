import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  mkdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {join, resolve} from 'node:path';

export function sampleManifest(name = 'appearance') {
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
export const base = `import {LitElement} from 'lit';
import {property, state} from 'lit/decorators.js';
export class Base extends LitElement {
  @property({type: String, attribute: 'appearance'}) variant: 'compact' | 'wide' = 'wide';
  @property({attribute: false}) hiddenValue = '';
  @state() pending = false;
  plain = '';
}
`;
const cards = `import {Base} from './base.js';
export class Direct extends Base {}
type Ctor<T> = new (...args: any[]) => T;
class Extra { extra = false; }
const MixedBase: Ctor<Extra> & typeof Base = class extends Base { extra = false; };
export class Mixed extends MixedBase {}
/** @attr appearance - Documented attribute. */
export class Documented extends Base {}
declare global {
  interface HTMLElementTagNameMap {
    'x-direct': Direct;
    'x-mixed': Mixed;
    'x-documented': Documented;
  }
}
customElements.define('x-direct', Direct);
customElements.define('x-mixed', Mixed);
customElements.define('x-documented', Documented);
`;

export async function fixture(
  root,
  {
    manifest = false,
    runtime = true,
    count = 1,
    installed = false,
    baseSource = base,
  } = {}
) {
  const pkg = join(root, 'library');
  const app = join(root, 'consumer');
  const deps = join(root, 'node_modules');
  await Promise.all(
    [pkg, app, deps].map((dir) => mkdir(dir, {recursive: true}))
  );
  await symlink(
    resolve(import.meta.dirname, 'legacy/node_modules/lit'),
    join(deps, 'lit'),
    'dir'
  );
  if (!installed) await symlink(pkg, join(deps, 'metadata-kit'), 'dir');
  const write = (dir, file, value) =>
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
  await write(pkg, 'base.ts', baseSource);
  await write(pkg, 'cards.ts', cards);
  await write(
    pkg,
    'extra.ts',
    `import {Base} from './base.js';
export class Reexported extends Base {}
declare global { interface HTMLElementTagNameMap { 'x-reexport': Reexported; } }
customElements.define('x-reexport', Reexported);
`
  );
  await write(
    pkg,
    'index.ts',
    "export {Reexported as PublicCard} from './extra.js';"
  );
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
      outDir: 'dist',
    },
    files: ['index.ts', 'cards.ts'],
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
  const artifact = (file) => readFile(join(pkg, 'dist', file), 'utf8');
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
        "import {html} from 'lit';",
        "import {Direct, Mixed} from 'metadata-kit/cards';",
        "import {PublicCard} from 'metadata-kit';",
        'export const entries = [Direct, Mixed, PublicCard];',
        'export const view = html`',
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
