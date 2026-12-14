import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-incompatible-type-binding', {
  valid: [
    markup('<div title="prefix ${1}${2}"></div>'),
    markup('<input maxlength="${1}${2}">'),
    markup('<input type="${"em"}${"ail"}">'),
    markup('<input .value=${"ok"}>'),
    markup('<input .value=${noChange}>'),
    markup('<input type="email">'),
    markup('<input ?disabled=${null}>'),
  ],
  invalid: [
    {
      code: markup('<input [|maxlength|]="${1}${"x"}">'),
      message: "Incompatible attribute value for 'maxlength'.",
    },
    {
      code: markup('<input [|type|]="${"em"}${"other"}">'),
      message: "Incompatible attribute value for 'type'.",
    },
    {
      code: markup('<input .[|value|]=${1}>'),
      message: "Type '1' is not assignable to 'string'.",
    },
    {
      code: markup('<input ${[|123|]}>'),
      message: 'An element binding requires a directive.',
    },
    {
      code: markup('<input [|type|]="bogus">'),
      message: "Incompatible attribute value for 'type'.",
    },
    {
      code: markup('<input ?[|disabled|]=${1}>'),
      message: "Type '1' is not assignable to 'boolean | null | undefined'.",
    },
  ],
});
