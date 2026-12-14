import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-complex-attribute-binding', {
  valid: [
    markup('<input value="ok">'),
    markup('<input .onclick=${() => {}}>'),
    markup('<div title=${42}></div>'),
  ],
  invalid: [
    {
      code:
        'declare const data: object;\n' +
        markup('<div [|title|]=${data}></div>'),
      message: "Use a property binding for complex values of 'title'.",
    },
    {
      code: markup('<input [|value|]=${{}}>'),
      message: "Use a property binding for complex values of 'value'.",
    },
    {
      code: markup('<input [|placeholder|]=${{foo: "bar"}}>'),
      message: "Use a property binding for complex values of 'placeholder'.",
    },
    {
      code: markup('<div [|title|]=${[1, 2]}></div>'),
      message: "Use a property binding for complex values of 'title'.",
    },
  ],
});
