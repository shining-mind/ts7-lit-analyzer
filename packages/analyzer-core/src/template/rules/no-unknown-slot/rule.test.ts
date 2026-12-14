import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unknown-slot',
  'resolves literal slots on the direct parent',
  `/** @slot heading - heading */
export class Panel extends HTMLElement {}
customElements.define("x-panel", Panel);
` +
    markup(
      '<x-panel><span slot="heading"></span><span slot="[|absent|]"></span></x-panel>'
    ),
  "Unknown slot 'absent'."
);
