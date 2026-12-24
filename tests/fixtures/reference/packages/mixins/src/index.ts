import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';

export class ShopElement extends LitElement {
  @property({attribute: 'display-label'})
  displayLabel = '';
}
