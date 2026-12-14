import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-boolean-in-attribute-binding', {
  valid: [
    markup('<input disabled>'),
    markup('<input required="">'),
    markup('<div aria-expanded=${true}></div>'),
    markup('<input ?required=${false}>'),
  ],
  invalid: [
    {
      code: markup('<input [|disabled|]=${false}>'),
      message:
        'Check boolean presence with ?disabled or serialize the value explicitly.',
    },
    {
      code: markup('<input [|maxlength|]=${true}>'),
      message:
        'Check boolean presence with ?maxlength or serialize the value explicitly.',
    },
    {
      code: markup('<input [|required|]="false">'),
      message:
        'Check boolean presence with ?required or serialize the value explicitly.',
    },
  ],
});
