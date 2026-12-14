import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-missing-import', {
  files: {
    'index.ts': "import './other.js';",
    'other.ts': `export class Other extends HTMLElement {}
customElements.define("x-other", Other);`,
  },
  valid: [
    "import './other.js';\n" + markup('<x-other></x-other>'),
    "import './index.js';\n" + markup('<x-other></x-other>'),
  ],
  invalid: [
    {
      code:
        "import type {Other} from './other.js';\n" +
        markup('<[|x-other|]></x-other>'),
      message: 'No static import path to the registration of <x-other>.',
    },
    {
      code: markup('<[|x-other|]></x-other>'),
      message: 'No static import path to the registration of <x-other>.',
    },
  ],
});
