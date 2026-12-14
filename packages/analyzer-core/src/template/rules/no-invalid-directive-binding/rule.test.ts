import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-invalid-directive-binding',
  'allows repeat in child position only',
  `import {repeat} from 'lit/directives/repeat.js';
` +
    markup(
      '<div [|title|]=${repeat([], () => 1)}>${repeat([], () => 1)}</div>'
    ),
  'Invalid directive placement or argument count.'
);
