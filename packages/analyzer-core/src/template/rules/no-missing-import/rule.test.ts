import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-missing-import',
  'distinguishes runtime and type-only imports',
  `import './good.js';
import type { Other } from './other.js';
` + markup('<x-good></x-good><[|x-other|]></x-other>'),
  'No static import path to the registration of <x-other>.',
  {
    'good.ts':
      "export class Good extends HTMLElement {} customElements.define('x-good', Good);",
    'other.ts':
      "export class Other extends HTMLElement {} customElements.define('x-other', Other);",
  }
);
