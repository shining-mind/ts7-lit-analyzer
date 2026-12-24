import {LitElement} from 'lit';
import {property} from 'lit/decorators.js';

const disabledOptions = {type: Boolean, attribute: 'action-disabled'} as const;

export class ActionBase extends LitElement {
  @property({attribute: 'action-label'})
  label = 'Choose';

  @property(disabledOptions)
  disabled = false;
}
