import {testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-invalid-tag-name', {
  valid: [
    `class Example extends HTMLElement {}
customElements.define("x-example", Example);`,
    `class Panel extends HTMLElement {}
customElements.define("x-panel-2", Panel);`,
  ],
  invalid: [
    {
      code: `class Example extends HTMLElement {}
customElements.define([|"broken"|], Example);`,
      message: "Invalid custom element name 'broken'.",
    },
    {
      code: `class Panel extends HTMLElement {}
customElements.define([|"X-panel"|], Panel);`,
      message: "Invalid custom element name 'X-panel'.",
    },
    {
      code: `class Panel extends HTMLElement {}
customElements.define([|"font-face"|], Panel);`,
      message: "Invalid custom element name 'font-face'.",
    },
  ],
});
