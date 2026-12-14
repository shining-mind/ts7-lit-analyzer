import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unknown-event',
  'compares event names against the DOM event map',
  markup('<input @input=${() => 1} @[|oops|]=${() => 1}>'),
  "Unknown event 'oops'."
);
