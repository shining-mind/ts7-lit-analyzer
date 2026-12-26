import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-event',
  defaults: 'off',
  strict: 'off',
  requires: ['events'],
  create({targets, incomplete}, report) {
    return {
      async binding({document, binding, tag, range, name}) {
        if (
          binding.kind !== 'event-listener' ||
          binding.shape !== 'expression-only'
        ) {
          return;
        }

        const target = await targets
          .forNamespace(binding.namespace)
          .event(tag, name);
        if (target.kind === 'missing') {
          report({document, range, message: `Unknown event '${name}'.`});
        } else if (target.kind === 'unavailable') {
          incomplete(
            'binding-type-unavailable',
            `Event name evidence for '${name}' is unavailable.`,
            range
          );
        }
      },
    };
  },
});
