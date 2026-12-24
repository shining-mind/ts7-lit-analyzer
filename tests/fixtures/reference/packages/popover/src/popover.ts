import {Base} from '@demo/headless/components/popover.js';

export class Popover extends Base {
  open = false;
}

declare global {
  interface HTMLElementTagNameMap {
    'x-popover': Popover;
  }
}
customElements.define('x-popover', Popover);
