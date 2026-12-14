import {markup, testRule} from '../../../../.test-dist/rule-fixture.js';

testRule('no-noncallable-event-binding', {
  valid: [
    markup('<div @click=${{handleEvent() {}}}></div>'),
    markup('<input @click=${() => {}}>'),
    markup('<input @focus=${null}>'),
    markup('<input @blur=${nothing}>'),
  ],
  invalid: [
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
