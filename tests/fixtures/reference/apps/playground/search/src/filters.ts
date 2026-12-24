import {html, LitElement} from 'lit';
import '@demo/popover';
import '@demo/badges';

export class Filters extends LitElement {
  close(): void {
    if (this.opened) this.opened = false;
  }
  opened = true;
  render() {
    return html`
      <x-popover trigger="click" ?arrow=${true} @hide=${() => this.close()}>
        <span slot="heading">Filter</span>
      </x-popover>
      <x-popover placement="top" ?modeless=${false}></x-popover>
      <x-popover .trigger=${"invalid"}></x-popover>
      <x-popover ></x-popover>
      <x-badge badge-label="All"></x-badge>
      <x-badge ></x-badge>
    `;
  }
  clear(): void {
    this.close();
  }
}
declare global { interface HTMLElementTagNameMap { 'x-filters': Filters } }
customElements.define('x-filters', Filters);
