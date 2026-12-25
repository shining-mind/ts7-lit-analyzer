import {markup, testRule} from '../../../../test/rule-fixture.js';

const click = markup('<button @click=${handler}></button>');
const rejected = markup('<button @[|click|]=${handler}></button>');

testRule('no-noncallable-event-binding', {
  valid: [
    'declare const handler: Function;' + click,
    'type Callback = Function; declare const handler: Callback;' + click,
    'declare const handler: Function | null | undefined;' + click,
    'declare const handler: (unrelated: string) => void;' + click,
    'declare const handler: {handleEvent: Function};' + click,
    'type Callback = Function; declare const handler: {handleEvent: Callback};' +
      click,
    'interface Function {tag: string} declare const handler: globalThis.Function;' +
      click,
    markup('<div @click=${{handleEvent() {}}}></div>'),
    markup('<input @click=${() => {}}>'),
    markup('<input @focus=${null}>'),
    markup('<input @blur=${nothing}>'),
  ],
  invalid: [
    {
      code:
        'interface Function {tag: string} declare const handler: Function;' +
        rejected,
      message:
        "Event listener type 'Function' is not callable and has no callable handleEvent.",
    },
    {
      code: 'declare const handler: Function | number;' + rejected,
      message:
        "Event listener type 'number' is not callable and has no callable handleEvent.",
    },
    {
      code:
        'interface Bad {handleEvent: number} declare const handler: Bad;' +
        rejected,
      message:
        "Event listener type 'Bad' is not callable and has no callable handleEvent.",
    },
    {
      code:
        'interface Function {tag: string} interface Bad {handleEvent: Function} declare const handler: Bad;' +
        rejected,
      message:
        "Event listener type 'Bad' is not callable and has no callable handleEvent.",
    },
    {
      code:
        'interface Nested {handleEvent: {handleEvent(): void}} declare const handler: Nested;' +
        rejected,
      message:
        "Event listener type 'Nested' is not callable and has no callable handleEvent.",
    },
    {
      code: markup('<div @[|change|]=${1}></div>'),
      message:
        "Event listener type '1' is not callable and has no callable handleEvent.",
    },
    {
      code: markup('<input @[|click|]=${{}}>'),
      message:
        "Event listener type '{}' is not callable and has no callable handleEvent.",
    },
    {
      code: markup('<input @[|click|]=${42}>'),
      message:
        "Event listener type '42' is not callable and has no callable handleEvent.",
    },
  ],
});
