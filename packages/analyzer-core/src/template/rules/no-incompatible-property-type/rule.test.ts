import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-incompatible-property-type', {
  valid: [
    `export class Example extends LitElement {
  static properties = {label: {type: Number}};
  label = 0;
}
customElements.define("x-example", Example);`,
    `export class Example extends LitElement {
  static properties = {label: {}};
  label = "";
}
customElements.define("x-example", Example);`,
    `export class Example extends LitElement {
  static properties = {label: {type: String}};
  label = "";
}
customElements.define("x-example", Example);`,
  ],
  invalid: [
    {
      code: `export class Example extends LitElement {
  static properties = {label: {type: [|Number|]}};
  label = "";
}
customElements.define("x-example", Example);`,
      message: "The Number converter does not match 'label'.",
    },
    {
      code: `export class Example extends LitElement {
  static properties = {label: {type: [|String|]}};
  label = 42;
}
customElements.define("x-example", Example);`,
      message: "The String converter does not match 'label'.",
    },
    {
      code: `export class Example extends LitElement {
  static properties = {label: {}};
  [|label|] = 42;
}
customElements.define("x-example", Example);`,
      message: "The String converter does not match 'label'.",
    },
  ],
});
