import {execFileSync} from 'node:child_process';
import {
  cp,
  mkdir,
  readdir,
  readFile,
  realpath,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {bundleBase} from './declaration-metadata.mjs';
import {
  installInheritedStatics,
  actionExample,
  mapsExample,
} from './inherited-statics.mjs';
import {
  installBundledMixin,
  buttonExample,
  thumbnailExample,
} from './bundled-mixin.mjs';

const sdk = resolve(import.meta.dirname, '../../node_modules/typescript');
const lit = join(import.meta.dirname, 'webcomponents/node_modules/lit');
export const referenceProfiles = Object.freeze({
  small: 0,
  standard: 250,
  large: 2000,
  stress: 10000,
});
const compilerOptions = {
  module: 'NodeNext',
  target: 'ES2022',
  strict: true,
  types: [],
  skipLibCheck: true,
  noEmitOnError: true,
  experimentalDecorators: true,
  useDefineForClassFields: false,
};

async function write(directory, file, value) {
  const path = join(directory, file);
  await mkdir(dirname(path), {recursive: true});
  const text =
    typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  await writeFile(path, text.trimEnd() + '\n', {flag: 'wx'});
}

// Copy the small pinned pnpm closure. Test edits must never write through
// links to the repository's dependencies or to its content-addressed store.
async function install(deps, material) {
  const copied = new Map();
  async function copy(path) {
    const source = await realpath(path);
    const {name, version, dependencies, optionalDependencies} = JSON.parse(
      await readFile(join(source, 'package.json'), 'utf8')
    );
    if (copied.has(name)) {
      if (copied.get(name) !== version)
        throw new Error('Conflicting versions of ' + name);
      return;
    }
    copied.set(name, version);
    await cp(source, join(deps, name), {
      recursive: true,
      force: false,
      errorOnExist: true,
      filter: (file) => basename(file) !== 'node_modules',
    });
    const modules = resolve(source, name.startsWith('@') ? '../..' : '..');
    for (const dep of Object.keys(dependencies ?? {})) {
      await copy(join(modules, dep));
    }
    if (name === 'typescript') {
      const native =
        '@typescript/typescript-' + process.platform + '-' + process.arch;
      if (!optionalDependencies?.[native])
        throw new Error('Unsupported SDK platform ' + native);
      await copy(join(modules, native));
    }
  }
  await copy(lit);
  await copy(sdk);
  if (material) await copy(join(dirname(lit), '@material/web'));
  return {
    lit: copied.get('lit'),
    typescript: copied.get('typescript'),
    material: copied.get('@material/web'),
  };
}

function compile(root, project) {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/typescript/bin/tsc'), '-p', project],
    {cwd: root, stdio: 'inherit'}
  );
}

const headless = '@demo/headless/components/popover.js';
const sourceBase = `import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';

/**
 * @fires {CustomEvent<void>} hide - Dismissed the popover.
 * @fires {CustomEvent<void>} position-updated - Position changed.
 * @slot heading - Heading content.
 */
export class Base extends LitElement {
  @property({type: String}) trigger: 'manual' | 'click' = 'manual';
  @property({type: Boolean}) arrow = false;
  @property({type: Boolean}) modeless = false;
  @property({type: String, attribute: 'placement'}) side: 'top' | 'bottom' = 'top';
  @property({attribute: false}) internal = false;
}

declare global {
  interface HTMLElementTagNameMap {
    'x-base-popover': Base;
  }
}
customElements.define('x-base-popover', Base);`;

const ui = `import {Base} from '${headless}';

export class Popover extends Base {
  open = false;
}

declare global {
  interface HTMLElementTagNameMap {
    'x-popover': Popover;
  }
}
customElements.define('x-popover', Popover);`;

async function library(root, name, target, entry, source, model, mapped) {
  const project = join(root, 'packages', name);
  const pkg = '@demo/' + name;
  await write(project, 'src/' + entry + '.ts', source);
  await write(project, 'tsconfig.json', {
    compilerOptions: {
      ...compilerOptions,
      declaration: true,
      declarationMap: mapped,
      rootDir: 'src',
      outDir: relative(project, join(target, 'dist')),
    },
    include: ['src'],
  });
  const metadata = {
    name: pkg,
    private: true,
    version: '1.0.0',
    type: 'module',
    customElements: './custom-elements.json',
    exports: {
      [name === 'headless' ? './components/popover.js' : '.']: {
        types: './dist/' + entry + '.d.ts',
        default: './dist/' + entry + '.js',
      },
    },
  };
  await write(target, 'package.json', metadata);
  if (target !== project)
    await write(project, 'package.json', {
      name: pkg,
      type: 'module',
      private: true,
    });
  await write(target, 'custom-elements.json', {
    schemaVersion: '1.0.0',
    modules: [
      {
        kind: 'javascript-module',
        path: 'dist/' + entry + '.js',
        declarations: [model],
      },
    ],
  });
  compile(root, project);
}

async function dependencies(root, deps) {
  const installed = join(deps, '@demo/headless');
  await library(
    root,
    'headless',
    installed,
    'base',
    sourceBase,
    {
      kind: 'class',
      name: 'Base',
      tagName: 'x-base-popover',
      members: ['side', 'internal'].map((name) => ({kind: 'field', name})),
      attributes: [
        {name: 'stale-side', fieldName: 'side'},
        {name: 'internal', fieldName: 'internal'},
      ],
    },
    true
  );
  const helper = await bundleBase(join(installed, 'dist/base.js'));
  await installBundledMixin(deps, helper);
  await app(root, 'buttons', 0, {
    button: buttonExample,
    thumbnail: thumbnailExample,
  });
  await installInheritedStatics(deps, helper);
  await app(root, 'actions', 0, {action: actionExample, maps: mapsExample});

  const linked = join(root, 'packages/ui');
  await library(
    root,
    'ui',
    linked,
    'popover',
    ui,
    {
      kind: 'class',
      name: 'Popover',
      tagName: 'x-popover',
      members: [],
      superclass: {name: 'Base', package: headless},
    },
    true
  );
  await symlink(
    process.platform === 'win32'
      ? linked
      : relative(join(deps, '@demo'), linked),
    join(deps, '@demo/ui'),
    'junction'
  );

  await library(
    root,
    'badges',
    join(deps, '@demo/badges'),
    'badge',
    `import {LitElement} from 'lit';
export class Badge extends LitElement {
  label = '';
  static get properties() {
    return Object.fromEntries([['label', {attribute: 'badge-label'}]]);
  }
}
declare global { interface HTMLElementTagNameMap { 'x-badge': Badge } }
customElements.define('x-badge', Badge);`,
    {
      kind: 'class',
      name: 'Badge',
      tagName: 'x-badge',
      members: [{kind: 'field', name: 'label'}],
      attributes: [{name: 'badge-label', fieldName: 'label'}],
    },
    false
  );
}
const counter = `import {LitElement} from 'lit';

/** @fires {Event} ready */
export class Counter extends LitElement {
  static properties = {
    displayName: {attribute: 'display-name'},
    active: {type: Boolean},
  };

  label(value: number): string {
    return String(value);
  }

  count = 0;
  displayName = '';
  active = false;
}`;

const filters = [
  "import {html, LitElement} from 'lit';",
  "import '@demo/ui';",
  "import '@demo/badges';",
  '',
  'export class Filters extends LitElement {',
  '  close(): void {',
  '    if (this.opened) this.opened = false;',
  '  }',
  '  opened = true;',
  '  render() {',
  '    return html`',
  '      <x-popover trigger="click" ?arrow=${true} @hide=${() => this.close()}>',
  '        <span slot="heading">Filter</span>',
  '      </x-popover>',
  '      <x-popover placement="top" ?modeless=${false}></x-popover>',
  '      <x-popover .trigger=${"invalid"}></x-popover>',
  '      <x-popover ></x-popover>',
  '      <x-badge badge-label="All"></x-badge>',
  '      <x-badge ></x-badge>',
  '    `;',
  '  }',
  '  clear(): void {',
  '    this.close();',
  '  }',
  '}',
  "declare global { interface HTMLElementTagNameMap { 'x-filters': Filters } }",
  "customElements.define('x-filters', Filters);",
].join('\n');

function materialConsumer(size) {
  const imports = ["import '@material/web/all.js';"];
  if (size) imports.push("import './catalog/item-0.js';");
  const method = [
    '  private renderBadge(value: boolean) {',
    '    if (value !== this.opened) return html`<md-icon>filter</md-icon>`;',
    '    return html`<md-assist-chip label="All"></md-assist-chip>`;',
    '  }',
  ];
  const controls = [
    '      <md-filled-button .disabled=${!this.opened}>Apply</md-filled-button>',
    '      <md-checkbox .checked=${this.opened}></md-checkbox>',
    '      ${this.renderBadge(true)}',
    '      <x-popover .open=${this.opened}></x-popover>',
  ];
  return [
    ...imports,
    filters
      .replace('  opened = true;', ['  opened = true;', ...method].join('\n'))
      .replace(
        '      <x-popover >',
        [...controls, '      <x-popover >'].join('\n')
      ),
  ].join('\n');
}

// Keep import depth logarithmic. A second edge to a shared helper models
// common library use without relying on an editor's recursion limit.
function catalogEntry(name, i, size, material) {
  const links = [i * 2 + 1, i * 2 + 2]
    .filter((child) => child < size)
    .map((child) => "import './item-" + child + ".js';");
  if (material) {
    links.push("import '../shared.js';");
    if (i % 5)
      return [
        "import {html} from 'lit';",
        ...links,
        'export const fragment' + i + ' = () => html`<span>' + i + '</span>`;',
      ].join('\n');
  }
  return [
    "import {LitElement, html} from 'lit';",
    ...links,
    'export class Item' + i + ' extends LitElement {',
    '  value = ' + i + ';',
    '  render() { return html`<span>${this.value}</span>`; }',
    '}',
    "customElements.define('x-" + name + '-' + i + "', Item" + i + ');',
  ].join('\n');
}

// A configured consumer with no analyzer plugin installed. Both profiles
// deliberately use the same name, so normalization to a name loses the policy.
async function rulesProject(root, deps) {
  const bases = join(deps, '@demo/rules');
  await write(bases, 'package.json', {
    name: '@demo/rules',
    version: '1.0.0',
    exports: {'./first': './quiet.json', './last': './checks.json'},
  });
  const name = 'ts7-lit-analyzer';
  await write(bases, 'quiet.json', {
    compilerOptions: {plugins: [{name, strict: false}]},
  });
  await write(
    bases,
    'checks.json',
    [
      '{',
      '  // Overrides take precedence over deprecated aliases.',
      '  "compilerOptions": {',
      '    "plugins": [{',
      '      "name": "ts7-lit-analyzer",',
      '      "strict": true,',
      '      "skipUnknownTags": true,',
      '      "rules": {"no-unknown-tag-name": [2]},',
      '    }],',
      '  }',
      '}',
    ].join('\n')
  );
  const app = join(root, 'apps/rules');
  await write(app, 'base.json', {
    extends: ['@demo/rules/first', '@demo/rules/last'],
  });
  await write(app, 'shared.json', {compilerOptions});
  await write(app, 'tsconfig.json', {
    extends: ['./base', './shared.json'],
    include: ['src'],
  });
  const template = [
    "import {html} from 'lit';",
    'export const content = html`',
    '  <x-absent></x-absent>',
    '  <button .excess=${1} @mystery=${() => {}}>Check</button>',
    '`;',
  ].join('\n');
  for (const name of ['a', 'b'])
    await write(app, 'src/' + name + '.ts', template);
}

async function app(root, name, size, files, material = false) {
  const project = join(root, 'apps', name);
  await write(project, 'tsconfig.json', {
    compilerOptions: {...compilerOptions, noEmit: true},
    include: ['src'],
  });
  for (const [file, text] of Object.entries(files)) {
    await write(project, 'src/' + file + '.ts', text);
  }

  for (let i = 0; i < size; i++) {
    await write(
      project,
      'src/catalog/item-' + i + '.ts',
      catalogEntry(name, i, size, material)
    );
  }
  if (material) {
    // The global tag map affects the lookup return type but cannot change
    // the declarations of the UI classes exported through this same barrel.
    await write(
      project,
      'src/types/lookup.d.ts',
      [
        'type Tag = keyof HTMLElementTagNameMap;',
        'export declare function lookup<T extends Tag>(tag: T): HTMLElementTagNameMap[T];',
      ].join('\n')
    );
    await write(
      project,
      'src/types/index.d.ts',
      [
        "export * from './lookup.js';",
        "export { LitElement as Component } from 'lit';",
      ].join('\n')
    );
    await write(
      project,
      'src/types/panel.d.ts',
      [
        "import { Component } from './index.js';",
        'export declare class Panel extends Component {}',
        'declare global { interface Window { activePanel?: Panel } }',
      ].join('\n')
    );
    await write(
      project,
      'src/shared.ts',
      [
        "import type { Panel } from './types/panel.js';",
        'export type Dimensions = Pick<Panel, "offsetWidth" | "offsetHeight">;',
        'export const version = 1;',
      ].join('\n')
    );
    for (let i = 0; i < 38; i++) {
      await write(
        project,
        'src/pages/page-' + i + '.ts',
        [
          "import {html, LitElement} from 'lit';",
          "import '../filters.js';",
          "import type { Panel } from '../types/panel.js';",
          'export class Page' + i + ' extends LitElement {',
          '  panel?: Panel;',
          '  render(){return html`<x-filters></x-filters>`;}',
          '}',
          "customElements.define('x-page-" + i + "',Page" + i + ');',
        ].join('\n')
      );
    }
  }
  compile(root, project);
}

async function referenceProject(root) {
  const library = join(root, 'packages/reference');
  await write(library, 'tsconfig.json', {
    compilerOptions: {
      ...compilerOptions,
      composite: true,
      declaration: true,
      declarationMap: true,
      rootDir: 'src',
      outDir: 'dist',
    },
    include: ['src'],
  });
  await write(
    library,
    'src/card.ts',
    [
      "import {css, html, LitElement} from 'lit';",
      'export class Card<T> extends LitElement {',
      '  static styles = css`:host { display: block; color: var(--card-color); }`;',
      '  value?: T;',
      '  render() { return html`<slot></slot>`; }',
      '}',
      'export class NumberCard extends Card<number> {}',
      "declare global { interface HTMLElementTagNameMap { 'x-number-card': NumberCard } }",
      "customElements.define('x-number-card', NumberCard);",
    ].join('\n')
  );
  compile(root, library);

  const consumer = join(root, 'apps/references');
  await write(consumer, 'tsconfig.json', {
    compilerOptions: {...compilerOptions, noEmit: true},
    references: [{path: '../../packages/reference'}],
    include: ['src'],
  });
  await write(
    consumer,
    'src/main.ts',
    [
      "import {html} from 'lit';",
      "import '../../../packages/reference/dist/card.js';",
      'export const content = html`<x-number-card .value=${1}></x-number-card>`;',
    ].join('\n')
  );
  compile(root, consumer);
}

export async function prepareEditorProject(
  directory,
  size = 250,
  {material = false} = {}
) {
  if (!Number.isSafeInteger(size) || size < 0 || size > 10000) {
    throw new Error('Expected --size between 0 and 10000');
  }
  await mkdir(directory, {recursive: true});
  const root = await realpath(directory);
  if ((await readdir(root)).length)
    throw new Error('Destination must be empty: ' + root);
  const deps = join(root, 'node_modules');
  const versions = await install(deps, material);
  await write(root, 'package.json', {
    name: 'editor-acceptance',
    private: true,
    type: 'module',
    dependencies: {lit: versions.lit, '@material/web': versions.material},
    devDependencies: {typescript: versions.typescript},
  });
  await dependencies(root, deps);
  await rulesProject(root, deps);
  await referenceProject(root);
  await app(root, 'catalog', 0, {
    counter,
    register:
      "import {Counter} from './counter.js';\ncustomElements.define('x-counter', Counter);",
    a: [
      "import {html} from 'lit';",
      "import './register.js';",
      '',
      'const model = {selectedCountForPreview: 1};',
      'html`<x-counter .count=${model.selectedCountForPreview}></x-counter>`;',
      "html`<x-counter .count=${'bad'}></x-counter>`;",
      'html``;',
    ].join('\n'),
    b: "import {html} from 'lit';\nhtml`<x-counter .count=${'two'}></x-counter>`;",
  });
  await app(
    root,
    'search',
    size,
    {
      filters: material ? materialConsumer(size) : filters,
      results: [
        "import {html} from 'lit';",
        "import '@demo/ui';",
        'html`<x-popover .side=${"left"}></x-popover>`;',
        'html`<x-filters .opened=${true}></x-filters>`;',
      ].join('\n'),
    },
    material
  );
  // Outside the application's include. Each new import adds exactly one
  // component and its existing dependency to the active graph.
  for (let i = 0; i < 6; i++) {
    await write(
      root,
      'apps/search/optional/' + i + '.ts',
      [
        "import {LitElement} from 'lit';",
        'export class Option' + i + ' extends LitElement { enabled = true; }',
        "customElements.define('x-option-" + i + "', Option" + i + ');',
      ].join('\n')
    );
  }
  await write(root, '.vscode/settings.json', {
    'js/ts.experimental.useTsgo': true,
    'js/ts.tsdk.path': join(deps, 'typescript'),
    'files.autoSave': 'off',
    'editor.formatOnSave': false,
    'editor.suggestOnTriggerCharacters': true,
    'editor.wordBasedSuggestions': 'off',
    'ts7LitAnalyzer.analysis.trigger': 'onType',
    'ts7LitAnalyzer.logging.level': 'debug',
  });
  return root;
}

export async function prepareReferenceWorkspace(
  directory,
  {profile = 'standard', material = false} = {}
) {
  if (!Object.hasOwn(referenceProfiles, profile)) {
    throw new Error('Unknown reference profile: ' + profile);
  }
  return prepareEditorProject(directory, referenceProfiles[profile], {
    material,
  });
}

if (import.meta.main) {
  const {positionals, values} = parseArgs({
    options: {
      size: {type: 'string'},
      profile: {type: 'string'},
      material: {type: 'boolean'},
    },
    allowPositionals: true,
  });
  if (positionals.length !== 1 || !positionals[0]) {
    throw new Error(
      'Usage: pnpm editor:prepare <empty-directory> [--size 250 | --profile small|standard|large|stress] [--material]'
    );
  }
  if (values.size !== undefined && values.profile !== undefined) {
    throw new Error('--size and --profile are mutually exclusive');
  }
  const destination =
    values.profile === undefined
      ? await prepareEditorProject(
          positionals[0],
          values.size === undefined ? undefined : Number(values.size),
          {material: values.material}
        )
      : await prepareReferenceWorkspace(positionals[0], {
          profile: values.profile,
          material: values.material,
        });
  console.log('Open this folder in VS Code:', destination);
  console.log(
    'Start with apps/catalog/src/a.ts and b.ts. See docs/editor-acceptance.md.'
  );
}
