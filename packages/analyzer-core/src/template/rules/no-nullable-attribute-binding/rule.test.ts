import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-nullable-attribute-binding',
  'distinguishes removal from empty serialization',
  markup('<div title=${nothing}></div><div [|title|]=${null}></div>'),
  'Null and undefined commit empty text. Use nothing to remove the attribute.'
);
