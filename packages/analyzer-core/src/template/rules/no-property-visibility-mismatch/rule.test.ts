import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule(
  'no-property-visibility-mismatch',
  'distinguishes private and public state',
  `export class Example extends LitElement {
  static properties = {
    hiddenValue: {state: true},
    shown: {state: true},
  };

  private hiddenValue = 0;
  [|shown|] = 0;
}
customElements.define("x-example", Example);
`,
  'Internal state should be private or protected.'
);
