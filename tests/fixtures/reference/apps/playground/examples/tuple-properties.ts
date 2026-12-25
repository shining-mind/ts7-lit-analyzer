import {LitElement} from 'lit';
import {customElement, property} from 'lit/decorators.js';

@customElement('x-panel')
export class Panel extends LitElement {
  @property({type: Array}) pair: [string, string] = ['a', 'b'];
  @property({type: Array}) frozenPair: readonly [string, string] = ['a', 'b'];
  @property({type: Array}) list: string[] = [];
  @property({type: Array}) frozenList: readonly string[] = [];
  @property({type: Array}) bad = 1;
}

declare global {
  interface HTMLElementTagNameMap {
    'x-panel': Panel;
  }
}
