import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';

export const appearances = [
  'primary',
  'secondary',
  'tertiary',
  'outline',
  'quiet',
  'raised',
  'highlight',
  'flat',
  'low-contrast',
  'link',
  'warning',
  'emphasis',
  'alternate',
  'extra-subtle',
];

export const buttonExample = [
  "import {html} from 'lit';",
  "import {Button} from '@demo/buttons';",
  'export const element = Button;',
  'export const example = html`',
  '  <x-button rounding="big" appearance="outline"></x-button>',
  '  <x-button .appearance=${"primary"}></x-button>',
  '  <x-button ></x-button>',
  '  <x-button ?></x-button>',
  '  <x-button appearance=""></x-button>',
  '`;',
].join('\n');

export const thumbnailExample = [
  "import {html} from 'lit';",
  "import {Thumbnail} from '@demo/buttons/thumbnail';",
  'export const element = Thumbnail;',
  'export const view = html`<section>${true ? html`',
  '  <x-thumbnail .src=${"photo.jpg"}',
  '    width="400"',
  '    loading="lazy"></x-thumbnail>',
  '  <x-thumbnail ></x-thumbnail>',
  '  <x-thumbnail .></x-thumbnail>',
  '` : ""}</section>`;',
].join('\n');

/** Match a packaged constructor intersection whose runtime import skips a barrel.
 * Install only the consumer-facing artifacts, with no source or manifest. */
export function bundledMixinFiles(modules = '') {
  const files = new Map();
  const pkg = join(modules, '@demo/buttons');
  const tools = join(modules, '@demo/tools');
  const write = (root, name, value) => {
    const file = join(root, name);
    files.set(
      file,
      (typeof value === 'string' ? value : JSON.stringify(value, null, 2)) +
        '\n'
    );
    return file;
  };
  write(tools, 'package.json', {
    name: '@demo/tools',
    type: 'module',
    exports: {
      './mixins.js': {types: './dist/index.d.ts', default: './dist/index.js'},
    },
  });
  write(tools, 'dist/index.d.ts', "export * from './feature.js';");
  const mixin = write(
    tools,
    'dist/feature.d.ts',
    `
export declare class FormFeature { focusForm():void; }
type Constructor<T> = new (...args: any[]) => T;
export declare const WithForm: <T extends abstract new (...args:any[])=>{context?:string;proof?:string}>(parent:T) => Constructor<FormFeature> & T;`
  );
  write(tools, 'dist/index.js', "export * from './feature.js';");
  write(
    tools,
    'dist/feature.js',
    'export const WithForm = parent => class extends parent { focusForm(){} };'
  );
  write(pkg, 'package.json', {
    name: '@demo/buttons',
    type: 'module',
    exports: {
      '.': {types: './dist/button.d.ts', default: './dist/button.js'},
      './thumbnail': {
        types: './dist/thumbnail.d.ts',
        default: './dist/thumbnail.js',
      },
      './base': {
        types: './dist/base/base.d.ts',
        default: './dist/base/base.js',
      },
    },
  });
  write(
    pkg,
    'dist/base/types.d.ts',
    'export type Appearance = ' +
      appearances.map((value) => JSON.stringify(value)).join(' | ') +
      ';'
  );
  const declaration = write(
    pkg,
    'dist/base/base.d.ts',
    `import {LitElement} from 'lit';
import {createStyleSheet} from './styles.js';
import type {Appearance} from './types.js';
export declare abstract class Base extends LitElement {
  static createStyleSheet: typeof createStyleSheet;
  appearance?: Appearance;
  rounding?: 'small' | 'big';
  context?: string;
  plain?: boolean;
}`
  );
  const base = write(
    pkg,
    'dist/base/base.js',
    `import apply from '../../decorate.js';
import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';
import {consume} from './context.js';
import {createStyleSheet} from './styles.js';
var _Base;
var Base = class extends LitElement {};
_Base = Base;
_Base.styles = [LitElement.styles];
_Base.createStyleSheet = createStyleSheet;
apply([property({type: String})], Base.prototype, 'appearance', void 0);
apply([property({type: String})], Base.prototype, 'rounding', void 0);
apply([consume({})], Base.prototype, 'context', void 0);
export {Base};`
  );
  write(pkg, 'dist/base/context.js', 'export const consume = () => () => {};');
  write(
    pkg,
    'dist/base/styles.d.ts',
    'export declare function createStyleSheet(text: string): CSSStyleSheet;'
  );
  write(
    pkg,
    'dist/base/styles.js',
    'export function createStyleSheet(text) { const sheet = new CSSStyleSheet(); sheet.replaceSync(text); return sheet; }'
  );
  write(
    pkg,
    'dist/base/index.d.ts',
    "export {Base} from './base.js';\nexport * from './types.js';"
  );
  const barrel = write(
    pkg,
    'dist/base/index.js',
    "import {Base} from './base.js'; export {Base};"
  );
  write(
    pkg,
    'dist/button.d.ts',
    `import {Base} from './base/index.js';
type Constructor<T> = new (...args:any[]) => T;
declare const Button_base: Constructor<import('@demo/tools/mixins.js').FormFeature> & typeof Base;
export declare class Button extends Button_base {
  static formAssociated: boolean;
  disabled?: boolean;
}`
  );
  const button = write(
    pkg,
    'dist/button.js',
    `import apply from '../decorate.js';
import {Base} from './base/base.js';
import './base/index.js';
import {WithForm} from '@demo/tools/mixins.js';
import {property, customElement} from 'lit/decorators.js';
var _Button;
var Button = (_Button = class Button extends WithForm(Base) {},
  _Button.formAssociated = true,
  _Button.styles = [Base.styles],
  _Button.shadowRootOptions = {...Base.shadowRootOptions, delegatesFocus: true}, _Button);
apply([property({type:Boolean})], Button.prototype, "disabled", void 0);
Button = apply([customElement("x-button")], Button);
export {Button};`
  );
  // The optimizer bypassed the base re-export entirely for direct inheritance.
  const thumbnailDeclaration = write(
    pkg,
    'dist/thumbnail.d.ts',
    `import {Base} from './base/index.js';
export declare class Thumbnail extends Base {
  src?: string;
  readonly width?: number;
  readonly height?: number;
  readonly loading?: 'lazy' | 'eager';
  readonly internal?: string;
}
declare global {
  interface HTMLElementTagNameMap { 'x-thumbnail': Thumbnail; }
}`
  );
  const thumbnail = write(
    pkg,
    'dist/thumbnail.js',
    `import apply from '../decorate.js';
import {Base} from './base/base.js';
import {property, customElement} from 'lit/decorators.js';
const styles = 'img { max-width: 100% }';
var _Thumbnail;
var Thumbnail = (_Thumbnail = class Thumbnail extends Base {},
  _Thumbnail.styles = [Base.styles, Base.createStyleSheet(styles)], _Thumbnail);
apply([property({type: String})], Thumbnail.prototype, 'src', void 0);
apply([property({type: Number})], Thumbnail.prototype, 'width', void 0);
apply([property({type: Number})], Thumbnail.prototype, 'height', void 0);
apply([property({type: String})], Thumbnail.prototype, 'loading', void 0);
Thumbnail = apply([customElement("x-thumbnail")], Thumbnail);
export {Thumbnail};`
  );
  return {
    files,
    paths: {
      base,
      barrel,
      button,
      declaration,
      mixin,
      thumbnail,
      thumbnailDeclaration,
    },
  };
}

export async function installBundledMixin(modules, helper) {
  const {files, paths} = bundledMixinFiles(modules);
  for (const [path, text] of files) {
    await mkdir(dirname(path), {recursive: true});
    await writeFile(path, text, {flag: 'wx'});
  }
  await copyFile(helper, join(modules, '@demo/buttons/decorate.js'));
  return paths;
}
