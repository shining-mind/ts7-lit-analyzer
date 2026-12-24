import {LitElement} from 'lit';
export class Badge extends LitElement {
  label = '';
  static get properties() {
    return Object.fromEntries([['label', {attribute: 'badge-label'}]]);
  }
}
declare global { interface HTMLElementTagNameMap { 'x-badge': Badge } }
customElements.define('x-badge', Badge);
