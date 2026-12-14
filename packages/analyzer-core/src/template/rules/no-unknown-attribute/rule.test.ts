import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-unknown-attribute', {
  valid: [
    markup('<input ?readonly=${true}>'),
    markup('<input required>'),
    markup('<input data-custom="abc">'),
    markup('<div aria-label="text"></div>'),
  ],
  invalid: [
    {
      code: markup('<input ?[|missing|]=${true}>'),
      message: "Unknown attribute 'missing' on <input>.",
    },
    {
      code: markup('<input [|foo|]="">'),
      message: "Unknown attribute 'foo' on <input>.",
    },
  ],
});
