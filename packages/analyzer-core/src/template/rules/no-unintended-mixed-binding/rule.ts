import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unintended-mixed-binding',
  defaults: 'warn',
  strict: 'warn',

  syntax({document, binding, name, range}) {
    if (binding.kind === 'child' || binding.kind === 'element') {
      return;
    }

    if (
      binding.shape !== 'mixed' ||
      !/^["'}]$/.test(binding.strings?.at(-1) ?? '')
    ) {
      return;
    }

    return {
      document,
      range,
      message: `Unexpected text after the expression in '${name}'.`,
    };
  },
});
