import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-incompatible-property-type',
  'checks each converter against its field',
  `export class Example extends LitElement {
  static properties = {
    count: {type: Number},
    label: {type: [|Number|]},
  };

  count = 0;
  label = "";
}
customElements.define("x-example", Example);
`,
  "The Number converter does not match 'label'."
);
