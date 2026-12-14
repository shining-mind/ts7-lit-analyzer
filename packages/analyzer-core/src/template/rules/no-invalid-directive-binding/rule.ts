import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-directive-binding',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      value({document, range}, facts) {
        if (facts.kind === 'directive' && facts.outcome === 'invalid')
          report({
            document,
            range,
            message: 'Invalid directive placement or argument count.',
          });
      },
    };
  },
});
