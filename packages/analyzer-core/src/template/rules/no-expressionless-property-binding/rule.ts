import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-expressionless-property-binding',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      binding({document, syntax, name, range}) {
        if (syntax === 'expressionless')
          report({
            document,
            range,
            message: `Binding '${name}' requires an expression.`,
          });
      },
    };
  },
});
