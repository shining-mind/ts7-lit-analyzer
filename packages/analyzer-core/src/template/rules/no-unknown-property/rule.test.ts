import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const card = `export class Card extends HTMLElement { count = 0; }
customElements.define("x-card", Card);
`;

testRule('no-unknown-property', {
  valid: [
    markup('<input .readOnly=${true}>'),
    markup('<input .value=${""}>'),
    card + markup('<x-card .count=${1}></x-card>'),
  ],
  invalid: [
    {
      code: markup('<input .[|readonly|]=${true}>'),
      message: "Unknown property 'readonly' on <input>.",
    },
    {
      code: markup('<input .[|foo|]=${""}>'),
      message: "Unknown property 'foo' on <input>.",
    },
    {
      code: card + markup('<x-card .[|total|]=${1}></x-card>'),
      message: "Unknown property 'total' on <x-card>.",
    },
  ],
});
