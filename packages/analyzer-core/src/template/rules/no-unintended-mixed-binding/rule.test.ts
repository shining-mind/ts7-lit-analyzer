import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-unintended-mixed-binding', {
  valid: [
    markup('<input value="${1}%">'),
    markup('<input value=${"foo"} />'),
    markup('<input value="prefix ${1}">'),
  ],
  invalid: [
    {
      code: markup('<input [|value|]=${2}}>'),
      message: "Unexpected text after the expression in 'value'.",
    },
    {
      code: markup('<input [|value|]=${"foo"}" />'),
      message: "Unexpected text after the expression in 'value'.",
    },
    {
      code: markup("<input [|value|]=${1}' />"),
      message: "Unexpected text after the expression in 'value'.",
    },
  ],
});
