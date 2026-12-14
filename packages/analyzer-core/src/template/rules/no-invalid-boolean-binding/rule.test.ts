import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-invalid-boolean-binding',
  'checks target capability before source compatibility',
  markup('<input ?disabled=${true} ?[|type|]=${true}>'),
  "Boolean binding 'type' targets a non-boolean attribute."
);
