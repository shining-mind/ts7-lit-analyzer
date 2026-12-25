import {testRule} from '../../../../test/rule-fixture.js';

testRule('no-missing-element-type-definition', {
  valid: [
    ...['', 'export '].flatMap((modifier) =>
      ['List', 'List<number>', 'Names'].map(
        (
          entry
        ) => `${modifier}class List<T = string> extends HTMLElement { items: T[] = []; }
type Names = List<string>;
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': ${entry} } }`
      )
    ),
    `class List<T = string> extends HTMLElement { items: T[] = []; }
class Other extends HTMLElement { items: boolean[] = []; }
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': Other } }`,
    `export class Other extends HTMLElement {}
customElements.define("x-other", Other);
declare global { interface HTMLElementTagNameMap { "x-other": Other } }`,
    `class Panel extends HTMLElement {}
const registry = new CustomElementRegistry();
registry.define("x-panel", Panel);`,
  ],
  invalid: [
    {
      code: `class List<T = string> extends HTMLElement { items: T[] = []; }
customElements.define([|'x-list'|], List);`,
      message: "Declare 'x-list' in the global HTMLElementTagNameMap.",
    },
    {
      code: `class List<T = string> extends HTMLElement { items: T[] = []; }
customElements.define([|'x-list'|], List);
interface Other extends HTMLElement { items: boolean[]; }
declare global { interface HTMLElementTagNameMap { 'x-list': Other } }`,
      message: "Declare 'x-list' in the global HTMLElementTagNameMap.",
    },
    {
      code: `export class Other extends HTMLElement {}
customElements.define([|"x-other"|], Other);`,
      message: "Declare 'x-other' in the global HTMLElementTagNameMap.",
    },
    {
      code: `export class Other extends HTMLElement { count = 0; }
customElements.define([|"x-other"|], Other);
declare global { interface HTMLElementTagNameMap { "x-other": HTMLInputElement } }`,
      message: "Declare 'x-other' in the global HTMLElementTagNameMap.",
    },
  ],
});
