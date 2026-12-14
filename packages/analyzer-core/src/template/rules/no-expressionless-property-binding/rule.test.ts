import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-expressionless-property-binding', {
  valid: [
    markup('<input .value=${"ok"}>'),
    markup('<input disabled>'),
    markup('<input ?disabled=${false}>'),
    markup('<input @change=${() => {}}>'),
  ],
  invalid: [
    {
      code: markup('<input .[|value|]="text">'),
      message: "Binding 'value' requires an expression.",
    },
    {
      code: markup('<input ?[|disabled|]>'),
      message: "Binding 'disabled' requires an expression.",
    },
    {
      code: markup('<input @[|change|]="submit">'),
      message: "Binding 'change' requires an expression.",
    },
  ],
});
