import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-expressionless-property-binding',
  'requires an expression on a property',
  markup('<input .value=${"ok"}><input .[|value|]="text">'),
  "Binding 'value' requires an expression."
);
