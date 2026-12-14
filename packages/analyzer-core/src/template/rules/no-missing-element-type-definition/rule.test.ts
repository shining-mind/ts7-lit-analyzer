import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-missing-element-type-definition', {
  valid: [
    `export class Other extends HTMLElement {}
customElements.define("x-other", Other);
declare global { interface HTMLElementTagNameMap { "x-other": Other } }`,
    `class Panel extends HTMLElement {}
const registry = new CustomElementRegistry();
registry.define("x-panel", Panel);`,
  ],
  invalid: [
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
