import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-invalid-attribute-name',
  'checks literal aliases including whitespace',
  `export class Example extends LitElement {
  static properties = {
    first: {attribute: "valid-name"},
    second: {attribute: [|"bad name"|]},
  };

  first = "";
  second = "";
}
customElements.define("x-example", Example);
`,
  "Invalid attribute name 'bad name'."
);
