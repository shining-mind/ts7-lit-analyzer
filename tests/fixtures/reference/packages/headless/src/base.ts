import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';

/**
 * @fires {CustomEvent<void>} hide - Dismissed the popover.
 * @fires {CustomEvent<void>} position-updated - Position changed.
 * @slot heading - Heading content.
 */
export class Base extends LitElement {
  @property({type: String}) trigger: 'manual' | 'click' = 'manual';
  @property({type: Boolean}) arrow = false;
  @property({type: Boolean}) modeless = false;
  @property({type: String, attribute: 'placement'}) side: 'top' | 'bottom' = 'top';
  @property({attribute: false}) internal = false;
}

declare global {
  interface HTMLElementTagNameMap {
    'x-base-popover': Base;
  }
}
customElements.define('x-base-popover', Base);
