import {markup, testRule} from '../../../../test/rule-fixture.js';

const navigation = `export class ShopNavigation extends HTMLElement {
  icons: ('back' | 'menu')[] = [];
}
customElements.define('x-navigation', ShopNavigation);
const typed: ShopNavigation['icons'] = ['back'];
`;

const list = `export class ItemList<T = string> extends HTMLElement {
  items: T[] = [];
  getItems!: () => T[];
}
customElements.define('item-list', ItemList);
declare global { interface HTMLElementTagNameMap { 'item-list': ItemList } }
const names = ['cup'];
const ids = [42];
`;

testRule('no-incompatible-type-binding', {
  valid: [
    markup('<div title="prefix ${1}${2}"></div>'),
    markup('<input maxlength="${1}${2}">'),
    markup('<input type="${"em"}${"ail"}">'),
    markup('<input .value=${"ok"}>'),
    markup('<input .value=${noChange}>'),
    markup('<input type="email">'),
    markup('<input ?disabled=${null}>'),
    navigation + markup('<x-navigation .icons=${typed}></x-navigation>'),
    list + markup('<item-list .items=${names}></item-list>'),
    list + markup('<item-list .getItems=${() => names}></item-list>'),
  ],
  invalid: [
    {
      code: markup('<input [|maxlength|]="${1}${"x"}">'),
      message: "Incompatible attribute value for 'maxlength'.",
    },
    {
      code: markup('<input [|type|]="${"em"}${"other"}">'),
      message: "Incompatible attribute value for 'type'.",
    },
    {
      code: markup('<input .[|value|]=${1}>'),
      message: "Type '1' is not assignable to 'string'.",
    },
    {
      code: markup('<input ${[|123|]}>'),
      message: 'An element binding requires a directive.',
    },
    {
      code: markup('<input [|type|]="bogus">'),
      message: "Incompatible attribute value for 'type'.",
    },
    {
      code: markup('<input ?[|disabled|]=${1}>'),
      message: "Type '1' is not assignable to 'boolean | null | undefined'.",
    },
    {
      code:
        navigation +
        markup('<x-navigation .[|icons|]=${["typo"]}></x-navigation>'),
      message: `Type 'string[]' is not assignable to '("back" | "menu")[]'.`,
    },
    // #105 should accept the same values as the typed control above.
    {
      code:
        navigation +
        markup('<x-navigation .[|icons|]=${["back"]}></x-navigation>'),
      message: `Type 'string[]' is not assignable to '("back" | "menu")[]'.`,
    },
    {
      code: list + markup('<item-list .[|items|]=${ids}></item-list>'),
      message: "Type 'number[]' is not assignable to 'string[]'.",
    },
    {
      code: list + markup('<item-list .[|getItems|]=${() => ids}></item-list>'),
      message: "Type '() => number[]' is not assignable to '() => string[]'.",
    },
  ],
});
