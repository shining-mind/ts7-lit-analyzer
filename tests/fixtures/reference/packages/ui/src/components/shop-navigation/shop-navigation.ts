import {html, LitElement} from 'lit';
import {customElement, property} from 'lit/decorators.js';

@customElement('shop-navigation')
export class ShopNavigation extends LitElement {
  @property({attribute: false})
  leftIcons: ('back' | 'menu')[] = [];

  override render() {
    return html`<nav><slot></slot></nav>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'shop-navigation': ShopNavigation;
  }
}
