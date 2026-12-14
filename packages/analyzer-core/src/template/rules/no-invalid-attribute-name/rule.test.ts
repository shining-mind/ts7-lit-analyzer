import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-invalid-attribute-name', {
  valid: [
    `export class Example extends LitElement {
  static properties = {label: {attribute: "valid-name"}};
  label = "";
}
customElements.define("x-example", Example);`,
    `export class Example extends LitElement {
  static properties = {label: {attribute: false}};
  label = "";
}
customElements.define("x-example", Example);`,
  ],
  invalid: [
    {
      code: `export class Example extends LitElement {
  static properties = {label: {attribute: [|"bad name"|]}};
  label = "";
}
customElements.define("x-example", Example);`,
      message: "Invalid attribute name 'bad name'.",
    },
    {
      code: `export class Example extends LitElement {
  static properties = {label: {attribute: [|"bad/name"|]}};
  label = "";
}
customElements.define("x-example", Example);`,
      message: "Invalid attribute name 'bad/name'.",
    },
  ],
});
