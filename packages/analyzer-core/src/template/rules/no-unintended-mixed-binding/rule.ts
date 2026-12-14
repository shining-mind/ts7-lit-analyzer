import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unintended-mixed-binding',
  defaults: 'warn',
  strict: 'warn',

  create(_, report) {
    return {
      binding({document, syntax, name, range}) {
        if (syntax === 'trailing-text')
          report({
            document,
            range,
            message: `Unexpected text after the expression in '${name}'.`,
          });
      },
    };
  },
});
