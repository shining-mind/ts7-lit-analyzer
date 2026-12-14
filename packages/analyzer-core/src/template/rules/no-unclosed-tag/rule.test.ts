import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unclosed-tag',
  'allows void and optional end tags but requires a section end tag',
  markup('<input/><p>one<p>two<[|section|]/>'),
  'Missing closing tag for <section>.'
);
