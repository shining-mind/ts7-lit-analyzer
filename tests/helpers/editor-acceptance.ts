import {execFileSync} from 'node:child_process';
import {
  cp,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  lstat,
  readlink,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {
  basename,
  dirname,
  join,
  isAbsolute,
  relative,
  resolve,
  sep,
} from 'node:path';
import {parseArgs} from 'node:util';

const reference = resolve(import.meta.dirname, '../fixtures/reference');

async function write(directory: string, file: string, value: string) {
  const path = join(directory, file);
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, value.trimEnd() + '\n', {flag: 'wx'});
}

function compile(root: string, project: string) {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/typescript/bin/tsc'), '-p', project],
    {cwd: root, stdio: 'inherit'}
  );
}

// Only the generated installed shape lives in node_modules. Keep authored
// sources and manifests editable and let tsc create the actual maps.
async function buildExamples() {
  // These modules read the authored reference examples. Listing workloads
  // and capturing a product revision need to work before fixture setup.
  const {bundleBase} = await import('./declaration-metadata.js');
  const {installInheritedStatics} = await import('./inherited-statics.js');
  const {installBundledMixin} = await import('./bundled-mixin.js');
  const deps = join(reference, 'node_modules');
  const scope = join(deps, '@demo');
  await rm(scope, {recursive: true, force: true});
  await cp(join(reference, 'packages/rules'), join(scope, 'rules'), {
    recursive: true,
  });
  for (const name of ['headless', 'badges']) {
    const source = join(reference, 'packages', name);
    const target = join(scope, name);
    await mkdir(target, {recursive: true});
    for (const file of ['package.json', 'custom-elements.json']) {
      await cp(join(source, file), join(target, file));
    }
    compile(reference, source);
  }
  const helper = await bundleBase(join(scope, 'headless/dist/base.js'));
  await installBundledMixin(deps, helper);
  await installInheritedStatics(deps, helper);
  const popover = join(reference, 'packages/popover');
  compile(reference, popover);
  await symlink(relative(scope, popover), join(scope, 'popover'), 'dir');
  for (const name of ['buttons', 'actions', 'search', 'rules', 'examples'])
    compile(reference, join(reference, 'apps/playground', name));
}

function materialConsumer(filters: string, size: number) {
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
function catalogEntry(
  name: string,
  i: number,
  size: number,
  material: boolean
) {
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

async function expand(root: string, size: number, material: boolean) {
  const name = 'search';
  const project = join(root, 'apps/playground', name);
  if (material) {
    const file = join(project, 'src/filters.ts');
    await writeFile(
      file,
      materialConsumer((await readFile(file, 'utf8')).trimEnd(), size) + '\n'
    );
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

type CopyOptions = {size?: number; material?: boolean; catalogErrors?: boolean};

async function injectCounterErrors(root: string) {
  for (const [name, value, bad] of [
    ['selection-preview', '1', 'bad'],
    ['selection-total', '2', 'two'],
  ]) {
    const file = join(root, 'apps/catalog/src', name + '.ts');
    const source = await readFile(file, 'utf8');
    const valid = '.count=${' + value + '}';
    if (!source.includes(valid))
      throw new Error('Missing counter anchor in ' + file);
    await writeFile(file, source.replace(valid, ".count=${'" + bad + "'}"));
  }
}

export async function prepareReferenceWorkspace(
  directory: string,
  {size = 0, material = false, catalogErrors = false}: CopyOptions = {}
) {
  if (!Number.isSafeInteger(size) || size < 0 || size > 10000)
    throw new Error('Expected --size between 0 and 10000');
  await mkdir(directory, {recursive: true});
  const root = await realpath(directory);
  if ((await readdir(root)).length)
    throw new Error('Destination must be empty: ' + root);
  const origin = await realpath(reference);
  if (root.startsWith(origin + sep))
    throw new Error('Destination must be outside the reference workspace');
  // pnpm workspace links must stay relative. Copy the files themselves, never
  // the store hardlinks, and reject links that would escape a disposable copy.
  await cp(origin, root, {
    recursive: true,
    verbatimSymlinks: true,
    force: false,
    filter: async (file) => {
      if (['.vite', '.cache', '.git'].includes(basename(file))) return false;
      if ((await lstat(file)).isSymbolicLink()) {
        const target = await readlink(file);
        if (
          isAbsolute(target) ||
          !resolve(dirname(file), target).startsWith(origin + sep)
        )
          throw new Error('External reference link: ' + file);
      }
      return true;
    },
  });
  const settings = join(root, '.vscode/settings.json');
  const config = JSON.parse(await readFile(settings, 'utf8'));
  config['js/ts.tsdk.path'] = join(root, 'node_modules/typescript');
  await writeFile(settings, JSON.stringify(config, null, 2) + '\n');
  if (catalogErrors) await injectCounterErrors(root);
  if (size || material) await expand(root, size, material);
  return root;
}

export function prepareEditorProject(directory: string, size = 0) {
  return prepareReferenceWorkspace(directory, {size, catalogErrors: true});
}

if (import.meta.main) {
  const {positionals, values} = parseArgs({
    options: {
      size: {type: 'string'},
      material: {type: 'boolean'},
      setup: {type: 'boolean'},
      'catalog-errors': {type: 'boolean'},
    },
    allowPositionals: true,
  });
  if (values.setup && !positionals.length) await buildExamples();
  else if (positionals.length === 1 && !values.setup) {
    const destination = await prepareReferenceWorkspace(positionals[0], {
      size: Number(values.size ?? 0),
      material: !!values.material,
      catalogErrors: !!values['catalog-errors'],
    });
    console.log('Open this folder in VS Code:', destination);
  } else
    throw new Error(
      'Usage: pnpm editor:prepare <empty-directory> [--size 250] [--material] [--catalog-errors]'
    );
}
