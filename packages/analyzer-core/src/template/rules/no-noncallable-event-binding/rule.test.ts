import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-noncallable-event-binding',
  'accepts a listener object and rejects a number',
  markup('<div @click=${{handleEvent() {}}} @[|change|]=${1}></div>'),
  "Event listener type '1' is not callable and has no callable handleEvent."
);
