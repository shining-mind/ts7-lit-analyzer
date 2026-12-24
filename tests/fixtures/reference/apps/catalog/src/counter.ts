import {LitElement} from 'lit';

/** @fires {Event} ready */
export class Counter extends LitElement {
  static properties = {
    displayName: {attribute: 'display-name'},
    active: {type: Boolean},
  };

  label(value: number): string {
    return String(value);
  }

  count = 0;
  displayName = '';
  active = false;
}
