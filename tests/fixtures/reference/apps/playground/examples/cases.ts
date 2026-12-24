import {css, html, LitElement} from 'lit';

/**
 * @slot heading - Heading content.
 */
class ExamplePanel extends LitElement {
  static properties = {
    values: {type: Array},
    enabled: {type: Boolean, reflect: true},
  };

  values: [number, number] = [1, 2];
  enabled = false;
  readonly locked = true;
}
customElements.define('example-panel', ExamplePanel);

const tuple: [number, number] = [1, 2];
const handler: Function = () => {};
const text = '😀';

export const controls = html`
  <example-panel .values=${tuple} .enabled=${true} @click=${handler}>
    <span slot="heading">Heading</span>
  </example-panel>
  <input ?readonly=${true} .readOnly=${true} />
  <svg viewBox="0 0 10 10"><circle cx="5" /></svg>
  <style>
    p {
      color: red;
    }
  </style>
`;

export const examples = html`
  ${text}
  <example-panel .values=${42} .locked=${false}>
    😀<span slot="missing">Wrong slot</span>
  </example-panel>
  <input .readonly=${true} ?data-active=${true} />
  <svg viewbox="0 0 10 10"><circle unknown-svg="yes" /></svg>
  <unknown-sample></unknown-sample>
  <style>
    p {
      typo-style: 0;
    }
  </style>
`;

export const styles = css`
  p {
    color: red;
    typo-property: 0;
  }
`;
