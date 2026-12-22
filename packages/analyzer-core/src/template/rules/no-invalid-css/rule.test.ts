import {testRule} from '../../../../.test-dist/rule-fixture.js';

const css = "import {css} from 'lit';\n";
testRule('no-invalid-css', {
  valid: [
    css + 'css`a { color: #369; width: ${2}px; }`;',
    'html`<style>article { color: red }</style>`;',
  ],
  invalid: [
    {
      code: css + 'css`a { color:[|;|] width: ${12}px; }`;',
      message: 'property value expected',
    },
    {
      code: css + 'css`a { [|typo-one|]: 0 }`;',
      message: "Unknown property: 'typo-one'",
    },
    {
      code: css + 'css`a { [|typo-first|]: 0 }\na { color: red }`;',
      message: "Unknown property: 'typo-first'",
    },
    {
      code: css + 'css`a { color: red }\na { [|typo-last|]: 0 }`;',
      message: "Unknown property: 'typo-last'",
    },
    {
      code: 'html`<style>article { [|typo-style|]: 0 }</style>`;',
      message: "Unknown property: 'typo-style'",
    },
  ],
});
