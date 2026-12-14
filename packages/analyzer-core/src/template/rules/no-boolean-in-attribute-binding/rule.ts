import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-boolean-in-attribute-binding',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      value({document, range, name}, facts) {
        if (facts.kind === 'attribute' && facts.primary === 'boolean')
          report({
            document,
            range,
            message: `Check boolean presence with ?${name} or serialize the value explicitly.`,
          });
      },
    };
  },
});
