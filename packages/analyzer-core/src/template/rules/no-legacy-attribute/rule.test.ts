import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-legacy-attribute',
  'distinguishes double braces from Lit interpolation',
  markup('<input value=${"ok"}><input [|value|]="{{label}}">'),
  "Use Lit binding syntax for 'value'."
);
