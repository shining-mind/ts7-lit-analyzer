import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';

export const actionAttributes = [
  'busy',
  'disabled',
  'kind',
  'quiet',
  'shape',
  'size',
  'value',
  'variant',
  'width',
];
export const actionVariants = [
  'accent',
  'basic',
  'bold',
  'compact',
  'dark',
  'flat',
  'light',
  'link',
  'muted',
  'outline',
  'positive',
  'raised',
  'soft',
  'warning',
];

export const actionExample = [
  "import {html} from 'lit';",
  "import {Action} from '@demo/actions';",
  "import {SimpleAction} from '@demo/actions/simple';",
  'export {Action, SimpleAction};',
  'export const page = html`',
  '  <x-action variant="outline" shape="round"></x-action>',
  '  <x-action .variant=${"flat"}></x-action>',
  '  <x-action ></x-action>',
  '  <x-action ?></x-action>',
  '  <x-action sha></x-action>',
  '  <x-action variant=""></x-action>',
  '  <x-action shape=""></x-action>',
  '  <x-action size=""></x-action>',
  '  <x-simple-action variant="outline"></x-simple-action>',
  '  <x-simple-action ></x-simple-action>',
  '`;',
].join('\n');

export const mapsExample = [
  "import {html} from 'lit';",
  "export {MappedAction, MappedSimple, UnrelatedAction} from '@demo/actions/maps';",
  'export const page = html`',
  '  <x-mapped-action caption="outline"></x-mapped-action>',
  '  <x-mapped-action ></x-mapped-action>',
  '  <x-mapped-simple label="outline"></x-mapped-simple>',
  '  <x-mapped-simple ></x-mapped-simple>',
  '  <x-unrelated-action caption="example"></x-unrelated-action>',
  '  <x-unrelated-action ></x-unrelated-action>',
  '`;',
].join('\n');

/** The two consumers share a base but only one goes through the mixin.
 * Neither package supplies a manifest, sources or maps. */
export async function installInheritedStatics(modules, helper) {
  const write = async (root, name, value) => {
    const file = join(root, name);
    await mkdir(dirname(file), {recursive: true});
    await writeFile(
      file,
      (typeof value === 'string' ? value : JSON.stringify(value, null, 2)) +
        '\n',
      {flag: 'wx'}
    );
    return file;
  };
  // The runtime imports a grandparent through a different package. Its
  // public JS entry flattens the extra re-export kept in the declarations.
  const foundation = join(modules, '@demo/foundation');
  await write(foundation, 'package.json', {
    name: '@demo/foundation',
    type: 'module',
    exports: {
      '.': {types: './index.d.ts', default: './index.js'},
      './mixin.js': {types: './mixin.d.ts', default: './mixin.js'},
    },
  });
  await write(foundation, 'index.d.ts', "export * from './base/index.js';");
  await write(
    foundation,
    'index.js',
    "export {Foundation} from './base/foundation.js';"
  );
  await write(
    foundation,
    'base/index.d.ts',
    "export {Foundation} from './foundation.js';"
  );
  await write(
    foundation,
    'base/index.js',
    "export {Foundation} from './foundation.js';"
  );
  await write(
    foundation,
    'base/fn.d.ts',
    "export declare function theme(value: string): import('lit').CSSResult;"
  );
  await write(
    foundation,
    'base/fn.js',
    "import {unsafeCSS} from 'lit'; export const theme = value => unsafeCSS(value);"
  );
  await write(
    foundation,
    'base/foundation.d.ts',
    `import {LitElement} from 'lit';
import {theme} from './fn.js';
export declare class Foundation extends LitElement {
  static buildTheme: typeof theme;
}`
  );
  await write(
    foundation,
    'base/foundation.js',
    `import {LitElement} from 'lit';
import {theme} from './fn.js';
var _Foundation;
var Foundation = class extends LitElement {};
_Foundation = Foundation;
_Foundation.buildTheme = theme;
export {Foundation};`
  );

  await write(
    foundation,
    'mixin.d.ts',
    `
export declare class Feature { activate(): void; }
type Constructor<T> = new (...args: any[]) => T;
export declare const enhance: <T extends abstract new (...args: any[]) => {}>(parent: T) => Constructor<Feature> & T;`
  );
  await write(
    foundation,
    'mixin.js',
    'export const enhance = parent => class extends parent { activate() {} };'
  );

  const actions = join(modules, '@demo/actions');
  await write(actions, 'package.json', {
    name: '@demo/actions',
    type: 'module',
    exports: {
      '.': {types: './dist/action.d.ts', default: './dist/action.js'},
      './simple': {types: './dist/simple.d.ts', default: './dist/simple.js'},
      './maps': {types: './dist/maps.d.ts', default: './dist/maps.js'},
    },
  });
  await copyFile(helper, join(actions, 'runtime-e91.mjs'));
  await write(
    actions,
    'dist/base/index.d.ts',
    "export {ActionBase} from './base.js';"
  );
  await write(
    actions,
    'dist/base/index.js',
    "import {ActionBase} from './base.js'; export {ActionBase};"
  );
  const declaration = await write(
    actions,
    'dist/base/base.d.ts',
    `import {Foundation} from '@demo/foundation';
export type Variant = ${actionVariants.map((name) => JSON.stringify(name)).join(' | ')};
export declare abstract class ActionBase extends Foundation {
  variant?: Variant;
  shape?: 'round' | 'small' | 'big' | 'soft' | 'wide' | 'square' | 'circle' | 'pill';
  size?: 'xs' | 's' | 'm' | 'l' | 'xl';
  width?: number;
}`
  );
  const base = await write(
    actions,
    'dist/base/base.js',
    `import apply from '../../runtime-e91.mjs';
import {Foundation} from '@demo/foundation';
import {property} from 'lit/decorators.js';
var _ActionBase;
var ActionBase = class extends Foundation {};
_ActionBase = ActionBase;
_ActionBase.defaults = {density: 1, themes: ['dark', 'light']};
_ActionBase.styles = [Foundation.styles, Foundation.buildTheme("base")];
apply([property({type: String})], ActionBase.prototype, 'variant', void 0);
apply([property({type: String})], ActionBase.prototype, 'shape', void 0);
apply([property({type: String})], ActionBase.prototype, 'size', void 0);
apply([property({type: Number})], ActionBase.prototype, 'width', void 0);
export {ActionBase};`
  );
  await write(
    actions,
    'dist/action.d.ts',
    `import {ActionBase} from './base/index.js';
type Constructor<T> = new (...args: any[]) => T;
declare const Mixed: Constructor<import('@demo/foundation/mixin.js').Feature> & typeof ActionBase;
export declare class Action extends Mixed {
  disabled?: boolean;
  busy?: boolean;
  quiet?: boolean;
  kind?: string;
  value?: string;
}`
  );
  const action = await write(
    actions,
    'dist/action.js',
    `import apply from '../runtime-e91.mjs';
import {ActionBase} from './base/base.js';
import './base/index.js';
import {enhance} from '@demo/foundation/mixin.js';
import {property, customElement} from 'lit/decorators.js';
var _Action;
var Action = (_Action = class Action extends enhance(ActionBase) {},
  _Action.formAssociated = true,
  _Action.variant = 'filled',
  _Action.styles = [ActionBase.styles, ActionBase.buildTheme("action")],
  _Action.shadowRootOptions = {...ActionBase.shadowRootOptions, delegatesFocus: true}, _Action);
apply([property({type: Boolean})], Action.prototype, 'disabled', void 0);
apply([property({type: Boolean})], Action.prototype, 'busy', void 0);
apply([property({type: Boolean})], Action.prototype, 'quiet', void 0);
apply([property({type: String})], Action.prototype, 'kind', void 0);
apply([property({type: String})], Action.prototype, 'value', void 0);
Action = apply([customElement('x-action')], Action);
export {Action};`
  );

  await write(
    actions,
    'dist/simple.d.ts',
    `import {ActionBase} from './base/index.js';
export declare class SimpleAction extends ActionBase { label?: string; }
declare global { interface HTMLElementTagNameMap { 'x-simple-action': SimpleAction; } }`
  );
  await write(
    actions,
    'dist/simple.js',
    `import apply from '../runtime-e91.mjs';
import {ActionBase} from './base/base.js';
import {property} from 'lit/decorators.js';
var _SimpleAction;
var SimpleAction = (_SimpleAction = class SimpleAction extends ActionBase {},
  _SimpleAction.styles = [ActionBase.buildTheme("simple")], _SimpleAction);
apply([property({type: String})], SimpleAction.prototype, 'label', void 0);
export {SimpleAction};`
  );
  await write(
    actions,
    'dist/maps.d.ts',
    `import {ActionBase} from './base/index.js';
type Constructor<T> = new (...args: any[]) => T;
declare const Mixed: Constructor<import('@demo/foundation/mixin.js').Feature> & typeof ActionBase;
export declare class MappedAction extends Mixed { caption?: string; }
export declare class MappedSimple extends ActionBase { label?: string; }
export declare class UnrelatedAction extends HTMLElement { caption?: string; }
declare global {
  interface HTMLElementTagNameMap {
    'x-mapped-action': MappedAction;
    'x-mapped-simple': MappedSimple;
    'x-unrelated-action': UnrelatedAction;
  }
}`
  );
  await write(
    actions,
    'dist/maps.js',
    `import apply from '../runtime-e91.mjs';
import {ActionBase} from './base/base.js';
import './base/index.js';
import {enhance} from '@demo/foundation/mixin.js';
import {customElement} from 'lit/decorators.js';
var _MappedAction;
var MappedAction = (_MappedAction = class MappedAction extends enhance(ActionBase) {
  static ["properties"] = {...super["properties"], caption: {type: String}, variant: {attribute: false}};
}, _MappedAction.styles = [ActionBase.buildTheme("mapped")], _MappedAction);
var MappedSimple = class extends ActionBase {
  static properties = {label: {type: String}, variant: {attribute: false}};
};
var UnrelatedAction = class extends HTMLElement {
  static properties = {caption: {type: String}};
};
UnrelatedAction = apply([customElement('x-unrelated-action')], UnrelatedAction);
export {MappedAction, MappedSimple, UnrelatedAction};`
  );
  return {base, declaration, action};
}
