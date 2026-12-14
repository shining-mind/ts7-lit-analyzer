import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unintended-mixed-binding',
  'distinguishes a suffix from a stray brace',
  markup('<input value="${1}%"><input [|value|]=${2}}>'),
  "Unexpected text after the expression in 'value'."
);
