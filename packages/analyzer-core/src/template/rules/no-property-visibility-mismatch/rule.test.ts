import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-property-visibility-mismatch', {
  valid: [
    `export class Example extends LitElement {
  static properties = {shown: {state: true}};
  private shown = 0;
}
customElements.define("x-example", Example);`,
    `export class Example extends LitElement {
  static properties = {label: {}};
  label = "";
}
customElements.define("x-example", Example);`,
    `export class Example extends LitElement {
  static properties = {value: {state: true}};
  protected value = 0;
}
customElements.define("x-example", Example);`,
  ],
  invalid: [
    {
      code: `export class Example extends LitElement {
  static properties = {shown: {state: true}};
  [|shown|] = 0;
}
customElements.define("x-example", Example);`,
      message: 'Internal state should be private or protected.',
    },
    {
      code: `export class Example extends LitElement {
  static properties = {label: {}};
  private [|label|] = "";
}
customElements.define("x-example", Example);`,
      message: 'A public reactive property should be visible.',
    },
  ],
});
