import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-expressionless-property-binding',
  defaults: 'error',
  strict: 'error',

  syntax({document, binding, name, range}) {
    if (binding.shape !== 'static') {
      return;
    }

    if (
      binding.kind !== 'property' &&
      binding.kind !== 'boolean-attribute' &&
      binding.kind !== 'event-listener'
    ) {
      return;
    }

    return {
      document,
      range,
      message: `Binding '${name}' requires an expression.`,
    };
  },
});
