import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-complex-attribute-binding',
  'checks object serialization independently of property writes',
  markup('<input value="ok"><input [|value|]=${{}}>'),
  "Use a property binding for complex values of 'value'."
);
