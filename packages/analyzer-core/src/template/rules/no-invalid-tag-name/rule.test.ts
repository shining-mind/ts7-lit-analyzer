import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-invalid-tag-name',
  'checks registrations even without templates',
  `class Good extends HTMLElement {}
class Bad extends HTMLElement {}
customElements.define("x-good", Good);
customElements.define([|"broken"|], Bad);
`,
  "Invalid custom element name 'broken'."
);
