import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const panel = `/** @slot heading - heading */
export class Panel extends HTMLElement {}
customElements.define("x-panel", Panel);
`;

testRule('no-unknown-slot', {
  valid: [
    panel + markup('<x-panel><span slot="heading"></span></x-panel>'),
    panel + markup('<x-panel><span slot=${"dynamic"}></span></x-panel>'),
    panel +
      markup(
        '<x-panel><div slot="heading"><span slot="absent"></span></div></x-panel>'
      ),
  ],
  invalid: [
    {
      code:
        panel + markup('<x-panel><span slot="[|absent|]"></span></x-panel>'),
      message: "Unknown slot 'absent'.",
    },
    {
      code: panel + markup('<x-panel><[|div|]></div></x-panel>'),
      message: 'No default slot is documented.',
    },
  ],
});
