import {html, LitElement} from 'lit';
import {property} from 'lit/decorators.js';

const options = {attribute: 'aka'};

class ReferencedOptions extends LitElement {
  @property(options) label = '';
}

class InlineOptions extends LitElement {
  @property({attribute: 'aka'}) label = '';
}

customElements.define('referenced-options', ReferencedOptions);
customElements.define('inline-options', InlineOptions);

export const referenced = html`<referenced-options
  aka="ok"
  .label=${123}
  typo="bad"
></referenced-options>`;
export const inline = html`<inline-options
  aka="ok"
  .label=${123}
  typo="bad"
></inline-options>`;
