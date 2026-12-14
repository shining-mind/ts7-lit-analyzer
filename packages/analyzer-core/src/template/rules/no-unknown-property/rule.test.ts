import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unknown-property',
  'recognizes a native property with its original casing',
  markup('<input .readOnly=${true} .[|readonly|]=${true}>'),
  "Unknown property 'readonly' on <input>."
);
