import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

const repeatImport = "import {repeat} from 'lit/directives/repeat.js';\n";

const liveImport = "import {live} from 'lit/directives/live.js';\n";

testRule('no-invalid-directive-binding', {
  valid: [
    repeatImport + markup('<div>${repeat([], () => 1)}</div>'),
    liveImport + markup('<input .value=${live("ok")}>'),
    markup('<input ${123}>'),
  ],
  invalid: [
    {
      code:
        repeatImport + markup('<div [|title|]=${repeat([], () => 1)}></div>'),
      message: 'Invalid directive placement or argument count.',
    },
    {
      code: liveImport + markup('<input .[|value|]=${live("a", "b")}>'),
      message: 'Invalid directive placement or argument count.',
    },
    {
      code: repeatImport + markup('<div>${[|repeat([])|]}</div>'),
      message: 'Invalid directive placement or argument count.',
    },
  ],
});
