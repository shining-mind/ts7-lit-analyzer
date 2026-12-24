import {html, render} from 'lit';
import '@material/web/dialog/dialog.js';
import '@shop/components';
import {products, type ProductSelection} from '@shop/models';

let message = 'Choose an offer';
let open = false;
const choose = (event: CustomEvent<ProductSelection>) => {
  message = `Selected: ${event.detail.product.name}`;
  draw();
};
function draw(): void {
  render(
    html`<h1>Offers</h1>
      <p>${message}</p>
      <product-card
        .item=${products[0]}
        @product-select=${choose}
      ></product-card>
      <button
        @click=${() => {
          open = true;
          draw();
        }}
      >
        Offer details
      </button>
      <md-dialog
        .open=${open}
        .noFocusTrap=${true}
        @opened=${() => {}}
        @closed=${() => {
          open = false;
        }}
      >
        <span slot="headline">Offer details</span>
        <div slot="content">Local sample offer.</div>
        <div slot="actions">
          <button
            @click=${() => {
              open = false;
              draw();
            }}
          >
            Close
          </button>
        </div> </md-dialog
      ><a href="/apps/catalog/">Catalog</a>`,
    document.querySelector('#app')!
  );
}
draw();
