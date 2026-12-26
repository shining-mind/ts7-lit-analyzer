import {css, html} from 'lit';
import {property} from 'lit/decorators.js';
import {ShopElement} from '@shop/mixins';
import {price} from '@shop/directives';
import type {Product, ProductSelection} from '@shop/models';
import '@shop/ui';

export class GenericCard<T> extends ShopElement {
  static override properties = {
    ...super.properties,
    quantity: {type: String, attribute: 'amount'},
  };

  @property({attribute: false})
  item?: T;

  get quantity(): number {
    return this._quantity;
  }
  set quantity(value: number | string) {
    this._quantity = Number(value);
  }
  private _quantity = 1;
}

export class ProductCard extends GenericCard<Product> {
  static override styles = css`
    :host {
      display: block;
      border: 1px solid #999;
      padding: 1rem;
    }
  `;

  @property({type: Boolean})
  selected = false;

  private select(): void {
    if (this.item) {
      this.dispatchEvent(
        new CustomEvent<ProductSelection>('product-select', {
          detail: {product: this.item},
          bubbles: true,
          composed: true,
        })
      );
    }
  }

  override render() {
    return html`<article aria-selected=${String(this.selected)}>
      <h2>${this.item?.name}</h2>
      <p>${price(this.item?.price ?? 0)}</p>
      <shop-action @click=${this.select}>Select</shop-action>
    </article>`;
  }
}
