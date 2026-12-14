import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unknown-attribute',
  'recognizes a reflected name and excludes the binding modifier',
  markup('<input ?readonly=${true} ?[|missing|]=${false}>'),
  "Unknown attribute 'missing' on <input>."
);
