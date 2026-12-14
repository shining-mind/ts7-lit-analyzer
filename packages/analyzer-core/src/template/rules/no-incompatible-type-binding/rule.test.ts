import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-incompatible-type-binding',
  'checks a string property against the actual source type',
  markup('<input .value=${"ok"}><input .[|value|]=${1}>'),
  "Type '1' is not assignable to 'string'."
);
