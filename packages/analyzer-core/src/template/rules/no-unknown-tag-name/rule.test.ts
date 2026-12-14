import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-unknown-tag-name',
  'recognizes native names and highlights an unknown opening name',
  markup('<button></button><[|x-missing|]></x-missing>'),
  'Unknown HTML element <x-missing>.'
);
