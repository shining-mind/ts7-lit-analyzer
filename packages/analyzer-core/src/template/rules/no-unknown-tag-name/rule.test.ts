import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const card = `export class Card extends HTMLElement { count = 0; }
customElements.define("x-card", Card);
`;

testRule('no-unknown-tag-name', {
  valid: [
    markup('<button></button>'),
    markup('<div></div>'),
    card + markup('<x-card></x-card>'),
  ],
  invalid: [
    {
      code: markup('<[|x-missing|]></x-missing>'),
      message: 'Unknown HTML element <x-missing>.',
    },
    {
      code: markup('<[|element|]></element>'),
      message: 'Unknown HTML element <element>.',
    },
  ],
});
