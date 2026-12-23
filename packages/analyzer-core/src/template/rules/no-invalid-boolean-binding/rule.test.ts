import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-invalid-boolean-binding', {
  valid: [
    markup('<input ?disabled=${true}>'),
    markup('<input ?required=${false}>'),
    markup('<input ?disabled=${1}>'),
  ],
  invalid: [
    {
      code: markup('<svg ?[|focusable|]=${false}></svg>'),
      message: "Boolean binding 'focusable' targets a non-boolean attribute.",
    },
    {
      code: markup('<input ?[|type|]=${true}>'),
      message: "Boolean binding 'type' targets a non-boolean attribute.",
    },
    {
      code: markup('<input ?[|type|]=${123}>'),
      message: "Boolean binding 'type' targets a non-boolean attribute.",
    },
    {
      code: markup('<input ?[|value|]=${false}>'),
      message: "Boolean binding 'value' targets a non-boolean attribute.",
    },
  ],
});
