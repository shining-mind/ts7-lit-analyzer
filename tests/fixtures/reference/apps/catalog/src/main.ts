import {html, render} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {when} from 'lit/directives/when.js';
import {ifDefined} from 'lit/directives/if-defined.js';
import {createRef, ref} from 'lit/directives/ref.js';
import '@shop/components';
import '@shop/ui';
import {products, type Product, type ProductSelection} from '@shop/models';

let selected: Product | undefined;
const list = createRef<HTMLElement>();
const choose = (event: CustomEvent<ProductSelection>) => {
  selected = event.detail.product;
  draw();
};
function draw(): void {
  render(
    html`<shop-navigation .leftIcons=${['back']}>Catalog</shop-navigation>
      <h1>Catalog</h1>
      ${when(selected, () => html`<p>Selected: ${selected?.name}</p>`)}
      <section ${ref(list)}>
        ${repeat(
          products,
          (product) => product.id,
          (product) =>
            html` <product-card
              .item=${product}
              .selected=${selected?.id === product.id}
              title=${ifDefined(product.name || undefined)}
              @product-select=${choose}
            ></product-card>`
        )}
      </section>
      <a href="/apps/offers/">Offers</a>`,
    document.querySelector('#app')!
  );
}
draw();
