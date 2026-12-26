import {html} from 'lit';
import '@shop/components';
import {price} from '@shop/directives';
import type {ShopNavigation} from '@shop/ui';

export class ProductList<T = string> extends HTMLElement {
  items: T[] = [];
  getItems!: () => T[];
  accessor selection: T[] = [];
}

customElements.define('product-list', ProductList);

declare global {
  interface HTMLElementTagNameMap {
    'product-list': ProductList;
  }
}

const icons: ShopNavigation['leftIcons'] = ['back'];
const names = ['Stoneware cup'];
const ids = [42];

export const navigation = html`
  <shop-navigation .leftIcons=${icons}></shop-navigation>
  <shop-navigation .leftIcons=${['back']}></shop-navigation>
  <shop-navigation .leftIcons=${['typo']}></shop-navigation>
`;

export const quantities = html`
  <product-card amount="42" .quantity=${'42'}></product-card>
  <product-card .quantity=${42}></product-card>
  <product-card .quantity=${false}></product-card>
`;

export const lists = html`
  <product-list .items=${names} .getItems=${() => names}></product-list>
  <product-list .items=${ids} .getItems=${() => ids}></product-list>
  <product-list .selection=${names}></product-list>
  <product-list .selection=${ids}></product-list>
`;

export const label = html`<span>${price(18)}</span>`;
