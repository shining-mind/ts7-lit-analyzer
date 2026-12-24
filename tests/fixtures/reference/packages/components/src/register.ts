import {ProductCard} from './product-card.js';
customElements.define('product-card', ProductCard);

declare global {
  interface HTMLElementTagNameMap {
    'product-card': ProductCard;
  }
}
