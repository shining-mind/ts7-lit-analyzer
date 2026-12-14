import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-nullable-attribute-binding', {
  valid: [
    markup('<div title=${nothing}></div>'),
    markup('<input .value=${undefined}>'),
    markup('<input value=${noChange}>'),
    markup('<input .value=${null}>'),
  ],
  invalid: [
    {
      code: markup('<div [|title|]=${null}></div>'),
      message:
        'Null and undefined commit empty text. Use nothing to remove the attribute.',
    },
    {
      code: markup('<input [|value|]=${undefined}>'),
      message:
        'Null and undefined commit empty text. Use nothing to remove the attribute.',
    },
    {
      code: markup('<p [|title|]="label ${null}"></p>'),
      message:
        'Null and undefined commit empty text. Use nothing to remove the attribute.',
    },
  ],
});
