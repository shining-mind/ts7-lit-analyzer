import {LitElement} from 'lit';
import {property, state} from 'lit/decorators.js';
export class Base extends LitElement {
  @property({type: String, attribute: 'appearance'}) variant: 'compact' | 'wide' = 'wide';
  @property({attribute: false}) hiddenValue = '';
  @state() pending = false;
  plain = '';
}
