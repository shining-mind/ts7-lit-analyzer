import {testRule} from '../../../../test/rule-fixture.js';

function property(type: string, options = 'type: Array') {
  return `export class Example extends LitElement {
  static properties = {value: {${options}}};
  value!: ${type};
}
customElements.define("x-example", Example);`;
}

testRule('no-incompatible-property-type', {
  valid: [
    property('[string, string]'),
    property('readonly [string, string]'),
    'type Pair = readonly [number, number];\n' + property('Pair'),
    property('[first: string, second?: string]'),
    property('readonly [string, ...number[]]'),
    property('[number] | null | undefined'),
    property('number | readonly [string]'),
    property('string[]'),
    property('readonly string[]'),
    property('[string]', 'type: Object'),
    property('number', 'type: Array, attribute: false'),
    property('number', 'type: Array, converter: {fromAttribute: () => 1}'),
    property('unknown'),
    property('any'),
    property('never'),
    property('MissingType'),
    `export class Example<T> extends LitElement {
  static properties = {value: {type: Array}};
  value!: T;
}
customElements.define("x-example", Example);`,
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
      code: property('number', 'type: [|Array|]'),
      message: "The Array converter does not match 'value'.",
    },
    {
      code: property('{length: number}', 'type: [|Array|]'),
      message: "The Array converter does not match 'value'.",
    },
    {
      code: property('number | string | null', 'type: [|Array|]'),
      message: "The Array converter does not match 'value'.",
    },
    {
      code: property('[string]', 'type: [|Number|]'),
      message: "The Number converter does not match 'value'.",
    },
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
