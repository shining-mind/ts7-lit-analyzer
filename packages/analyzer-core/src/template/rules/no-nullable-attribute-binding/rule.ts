import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-nullable-attribute-binding',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      value({document, range}, facts) {
        if (facts.kind === 'attribute' && facts.primary === 'nullable')
          report({
            document,
            range,
            message:
              'Null and undefined commit empty text. Use nothing to remove the attribute.',
          });
      },
    };
  },
});
