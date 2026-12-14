import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-legacy-attribute', {
  valid: [
    markup('<input value=${"ok"}>'),
    markup('<input ?disabled=${true}>'),
    markup('<input placeholder="text">'),
  ],
  invalid: [
    {
      code: markup('<input [|value|]="{{label}}">'),
      message: "Use Lit binding syntax for 'value'.",
    },
    {
      code: markup('<input [|required?|]=${true}>'),
      message: "Use Lit binding syntax for 'required?'.",
    },
    {
      code: markup('<input [|title$|]="text">'),
      message: "Use Lit binding syntax for 'title$'.",
    },
    {
      code: markup('<input [|value|]="[[label]]">'),
      message: "Use Lit binding syntax for 'value'.",
    },
  ],
});
