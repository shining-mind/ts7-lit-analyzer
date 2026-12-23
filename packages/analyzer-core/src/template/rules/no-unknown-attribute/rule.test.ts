import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-unknown-attribute', {
  valid: [
    markup('<svg viewBox="0 0 1 1"><circle cx="1" stroke-width="2"/></svg>'),
    markup('<input ?readonly=${true}>'),
    markup('<input required>'),
    markup('<input data-custom="abc">'),
    markup('<div aria-label="text"></div>'),
  ],
  invalid: [
    {
      code: markup('<svg><path [|cx|]="1"/></svg>'),
      message: "Unknown attribute 'cx' on <path>.",
    },
    {
      code: markup('<svg [|viewbox|]="0 0 1 1"></svg>'),
      message: "Unknown attribute 'viewbox' on <svg>.",
    },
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
