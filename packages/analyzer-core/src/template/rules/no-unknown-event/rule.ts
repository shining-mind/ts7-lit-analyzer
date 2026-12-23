import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-event',
  defaults: 'off',
  strict: 'off',
  requires: ['events'],
  create({targets}, report) {
    return {
      async binding({document, binding, tag, range, name}) {
        if (
          binding.kind !== 'event-listener' ||
          binding.shape !== 'expression-only'
        ) {
          return;
        }

        if (
          await targets
            .forNamespace(binding.namespace)
            .isUnknownEvent(tag, name)
        ) {
          report({document, range, message: `Unknown event '${name}'.`});
        }
      },
    };
  },
});
