import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-missing-element-type-definition',
  'checks registrations against the global map',
  `export class Good extends HTMLElement {}
export class Other extends HTMLElement {}
customElements.define("x-good", Good);
customElements.define([|"x-other"|], Other);
declare global { interface HTMLElementTagNameMap { "x-good": Good } }
`,
  "Declare 'x-other' in the global HTMLElementTagNameMap."
);
