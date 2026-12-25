import {testRule} from '../../../../test/rule-fixture.js';

const message =
  "Generic element 'x-list' requires a global HTMLElementTagNameMap entry. Without it, the analyzer cannot determine the type arguments and check property bindings.";
const list = 'class List<T = string> extends HTMLElement { items: T[] = []; }';

testRule('no-missing-generic-element-type-definition', {
  valid: [
    ...['List', 'List<number>', 'Names'].map(
      (entry) => `${list}
type Names = List<string>;
customElements.define('x-list', List);
declare global { interface HTMLElementTagNameMap { 'x-list': ${entry} } }`
    ),
    `${list}
class Fixed extends List<number> {}
customElements.define('x-fixed', Fixed);`,
    `${list}
const registry = new CustomElementRegistry();
registry.define('x-list', List);`,
    `${list}
customElements.define('invalid', List);`,
    `${list}
class Other extends HTMLElement {}
customElements.define('x-list', List);
customElements.define('x-list', Other);`,
  ],
  invalid: [
    {
      code: `${list}
customElements.define([|'x-list'|], List);`,
      message,
    },
    {
      code: `export class List<T> extends HTMLElement { items: T[] = []; }
interface HTMLElementTagNameMap { 'x-list': List<number> }
customElements.define([|'x-list'|], List);`,
      message,
    },
    {
      code: `import {customElement as register} from 'lit/decorators.js';
@register([|'x-list'|])
export class List<T = number> extends LitElement {}`,
      message,
    },
  ],
});
