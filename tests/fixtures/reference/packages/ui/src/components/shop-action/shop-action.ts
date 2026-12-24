import {html} from 'lit';
import {customElement} from 'lit/decorators.js';
import '@material/web/button/filled-button.js';
import {ActionBase} from '../../abstract/action-base/action-base.js';
import {WithEmphasis} from '../../mixins/with-emphasis/with-emphasis.js';

@customElement('shop-action')
export class ShopAction extends WithEmphasis(ActionBase) {
  override render() {
    return html`<md-filled-button .disabled=${this.disabled}
      ><slot>${this.label}</slot></md-filled-button
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'shop-action': ShopAction;
  }
}
