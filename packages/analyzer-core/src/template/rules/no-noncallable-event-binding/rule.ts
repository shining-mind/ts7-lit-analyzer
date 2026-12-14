import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-noncallable-event-binding',
  defaults: 'error',
  strict: 'error',

  create({checks}, report) {
    return {
      async value({document, range}, facts) {
        if (facts.kind !== 'listener') {
          return;
        }

        const listener = facts.listeners.find(
          ({compatibility}) => compatibility === 'incompatible'
        );
        if (!listener) {
          return;
        }

        const sourceTypeText = await checks.checker.typeToString(
          listener.source
        );
        report({
          document,
          range,
          message: `Event listener type '${sourceTypeText}' is not callable and has no callable handleEvent.`,
          sourceTypeText,
        });
      },
    };
  },
});
