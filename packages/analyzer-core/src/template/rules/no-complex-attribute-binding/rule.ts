import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-complex-attribute-binding',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      value({document, range, name}, facts) {
        if (facts.kind === 'attribute' && facts.primary === 'complex')
          report({
            document,
            range,
            message: `Use a property binding for complex values of '${name}'.`,
          });
      },
    };
  },
});
