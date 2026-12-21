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
      code: `class Base extends LitElement {
  static properties = { label: {attribute: [|"bad prop"|]} };
  label = "";
}
export class Child extends Base {}
customElements.define("x-child", Child);`,
      message: "Invalid attribute name 'bad prop'.",
    },
    {
      code: `import {property as field} from 'lit/decorators.js';
export class Example extends LitElement {
  @field({attribute: [|"bad prop"|]}) label = "";
}
customElements.define("x-example", Example);`,
      message: "Invalid attribute name 'bad prop'.",
    },
    {
      code: `import {property as field} from 'lit/decorators.js';
export class Example extends LitElement { label = ""; }
__decorate([field({attribute: [|"bad prop"|]})], Example.prototype, "label", void 0);
customElements.define("x-example", Example);`,
      message: "Invalid attribute name 'bad prop'.",
    },
    {
      code: `export class Example extends LitElement {
  static get prop\\u0065rties() { return {label: {attribute: [|"bad prop"|]}}; }
  label = "";
}
customElements.define("x-example", Example);`,
      message: "Invalid attribute name 'bad prop'.",
    },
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
