import {mkdirSync, readFileSync, readdirSync, symlinkSync} from 'node:fs';
import {join, sep} from 'node:path';
import {createTemporaryProject} from '../project-builder.js';

export const referenceRoot = join(import.meta.dirname, '../fixtures/reference');

/** Keep the package layout test-owned and share only read-only dependencies. */
export function createDiscoveryProject(
  register: (dispose: () => void) => void,
  dependencies = referenceRoot
) {
  const {root, write, dispose} = createTemporaryProject();
  register(dispose);
  const source = join(dependencies, 'apps/playground/discovery');
  for (const file of readdirSync(source, {recursive: true, encoding: 'utf8'})) {
    if (!file.endsWith('.ts') && !file.endsWith('.json')) continue;
    write(file, readFileSync(join(source, file), 'utf8'));
  }
  write(
    'package.json',
    JSON.stringify({name: 'discovery-consumer', private: true, type: 'module'})
  );
  const modules = join(root, 'node_modules');
  mkdirSync(join(modules, '@material'), {recursive: true});
  for (const name of ['lit', 'lit-element', '@material/web']) {
    symlinkSync(
      join(dependencies, 'node_modules', name),
      join(modules, name),
      'junction'
    );
  }

  // The barrel and consumer reach one physical class through different links.
  const scope = 'node_modules/@fixture';
  const installed = 'node_modules/.pnpm/local/node_modules/@fixture';
  const barrel = 'node_modules/.pnpm/reexport/node_modules/@fixture';
  mkdirSync(join(root, scope), {recursive: true});
  write(
    scope + '/declaration-only/index.d.ts',
    `export class DeclarationOnlyElement extends HTMLElement {
  label: string;
}

declare global {
  interface HTMLElementTagNameMap {
    'fixture-declaration-only': DeclarationOnlyElement;
  }
}
`
  );
  write(
    scope + '/declaration-only/package.json',
    JSON.stringify({
      name: '@fixture/declaration-only',
      version: '1.0.0',
      private: true,
      type: 'module',
      types: './index.d.ts',
      exports: {'.': {types: './index.d.ts'}},
    })
  );
  write(
    scope + '/dual/index.d.ts',
    `export class DualElement extends HTMLElement {
  get count(): string;
  set count(value: string);
}

declare global {
  interface HTMLElementTagNameMap {
    'fixture-dual': DualElement;
  }
}
`
  );
  write(
    scope + '/dual/index.js',
    `export class DualElement extends HTMLElement {
  static observedAttributes = ['count'];

  _count = 0;

  get count() {
    return this._count;
  }

  set count(value) {
    this._count = value;
  }
}

customElements.define('fixture-dual', DualElement);
`
  );
  write(
    scope + '/dual/package.json',
    JSON.stringify({
      name: '@fixture/dual',
      version: '1.0.0',
      private: true,
      type: 'module',
      types: './index.d.ts',
      exports: {'.': {types: './index.d.ts', default: './index.js'}},
    })
  );
  write(
    installed + '/js-only/element.js',
    `export class JsOnlyElement extends HTMLElement {
  count = 0;
}

customElements.define('fixture-js-only', JsOnlyElement);
`
  );
  write(
    installed + '/js-only/index.js',
    `export {JsOnlyElement} from './element.js';
`
  );
  write(
    installed + '/js-only/package.json',
    JSON.stringify({
      name: '@fixture/js-only',
      version: '1.0.0',
      private: true,
      type: 'module',
      main: './index.js',
      exports: {'.': './index.js'},
    })
  );
  write(
    barrel + '/reexport/index.js',
    `export {JsOnlyElement as PublicJsOnlyElement} from '@fixture/js-only';
`
  );
  write(
    barrel + '/reexport/package.json',
    JSON.stringify({
      name: '@fixture/reexport',
      version: '1.0.0',
      private: true,
      type: 'module',
      main: './index.js',
      exports: {'.': './index.js'},
      dependencies: {'@fixture/js-only': 'file:../js-only'},
    })
  );

  for (const importer of [scope, barrel]) {
    symlinkSync(
      join(root, installed, 'js-only'),
      join(root, importer, 'js-only'),
      'junction'
    );
  }
  symlinkSync(
    join(root, barrel, 'reexport'),
    join(root, scope, 'reexport'),
    'junction'
  );
  const consumer = readFileSync(join(source, 'src/consumer.ts'), 'utf8');
  write(
    'src/consumer.ts',
    `import {DeclarationOnlyElement} from '@fixture/declaration-only';
import {DualElement} from '@fixture/dual';
// @ts-expect-error -- The JS-only fixture intentionally has no declarations.
import {JsOnlyElement} from '@fixture/js-only';
// @ts-expect-error -- Re-exported JS-only component has no declarations.
import {PublicJsOnlyElement} from '@fixture/reexport';
` +
      consumer +
      `const declarationOnly = new DeclarationOnlyElement();
declarationOnly.label = 'declared';

const dual = new DualElement();
dual.count = 'declaration wins';

const jsOnly = new JsOnlyElement();
jsOnly.count = 1;

const reexported = new PublicJsOnlyElement();
reexported.count = 1;
`
  );
  return root + sep;
}
