import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-unclosed-tag', {
  valid: [
    markup('<input/>'),
    markup('<p>one<p>two'),
    markup('<img />'),
    markup('<div></div>'),
  ],
  invalid: [
    {
      code: markup('<[|section|]/>'),
      message: 'Missing closing tag for <section>.',
    },
    {
      code: markup('<[|div|]><div></div>'),
      message: 'Missing closing tag for <div>.',
    },
    {
      code: markup('<[|x-card|]></div>'),
      message: 'Missing closing tag for <x-card>.',
    },
  ],
});
