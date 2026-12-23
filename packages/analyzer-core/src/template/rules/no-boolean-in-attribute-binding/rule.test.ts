import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-boolean-in-attribute-binding', {
  valid: [
    markup('<input disabled>'),
    markup('<input required="">'),
    markup('<div aria-expanded=${true}></div>'),
    markup('<input ?required=${false}>'),
    markup('<svg focusable="false"></svg>'),
    markup('<svg focusable=${String(false)}></svg>'),
    markup('<svg aria-expanded=${false}></svg>'),
  ],
  invalid: [
    {
      code: markup('<input [|disabled|]=${false}>'),
      message:
        'Use ?disabled with a boolean expression to toggle the attribute.',
    },
    {
      code: markup('<input [|maxlength|]=${true}>'),
      message: "Use a numeric value for 'maxlength' instead of a boolean.",
    },
    {
      code: markup('<input [|required|]="false">'),
      message:
        'Use ?required with a boolean expression to toggle the attribute.',
    },
    {
      code: markup('<svg [|focusable|]=${false}></svg>'),
      message:
        "Serialize the boolean value for 'focusable' explicitly as text.",
    },
    {
      code: markup('<svg><feConvolveMatrix [|preserveAlpha|]=${true}/></svg>'),
      message:
        "Serialize the boolean value for 'preserveAlpha' explicitly as text.",
    },
    {
      code: markup('<input [|type|]=${true}>'),
      message: "Use an allowed value for 'type' instead of a boolean.",
    },
  ],
});
