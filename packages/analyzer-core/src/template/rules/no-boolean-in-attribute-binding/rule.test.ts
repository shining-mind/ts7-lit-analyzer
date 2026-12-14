import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-boolean-in-attribute-binding',
  'accepts presence but rejects an ordinary boolean expression',
  markup('<input disabled><input [|disabled|]=${false}>'),
  'Check boolean presence with ?disabled or serialize the value explicitly.'
);
