import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const card = `export class Card extends HTMLElement { count = 0; }
customElements.define("x-card", Card);
`;

testRule('no-unknown-tag-name', {
  valid: [
    markup('<svg><linearGradient/><circle/><path/></svg>'),
    markup('<button></button>'),
    markup('<div></div>'),
    card + markup('<x-card></x-card>'),
  ],
  invalid: [
    {
      code: markup('<svg><[|circel|]/></svg>'),
      message: 'Unknown SVG element <circel>.',
    },
    {
      code: markup('<[|circle|]></circle>'),
      message: 'Unknown HTML element <circle>.',
    },
    {
      code: card + markup('<svg><[|x-card|]/></svg>'),
      message: 'Unknown SVG element <x-card>.',
    },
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
