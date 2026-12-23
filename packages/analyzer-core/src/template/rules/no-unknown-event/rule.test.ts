import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const card = `/** @fires save - saved */
export class Card extends HTMLElement { count = 0; }
customElements.define("x-card", Card);
`;

const undocumented = `export class Card extends HTMLElement { count = 0; }
customElements.define("x-card", Card);
`;

testRule('no-unknown-event', {
  valid: [
    markup('<svg><path @click=${console.log}/></svg>'),
    markup('<input @input=${() => 1}>'),
    markup('<input @click=${console.log}>'),
    card + markup('<x-card @save=${console.log}></x-card>'),
    card + markup('<x-card @click=${console.log}></x-card>'),
    undocumented + markup('<x-card @custom=${console.log}></x-card>'),
  ],
  invalid: [
    {
      code: markup('<svg><path @[|clik|]=${console.log}/></svg>'),
      message: "Unknown event 'clik'.",
    },
    {
      code: markup('<input @[|oops|]=${() => 1}>'),
      message: "Unknown event 'oops'.",
    },
    {
      code: card + markup('<x-card @[|missing|]=${console.log}></x-card>'),
      message: "Unknown event 'missing'.",
    },
  ],
});
