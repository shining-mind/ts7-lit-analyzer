import {TypeFlags} from 'typescript/async';
import {defineRule} from '../../dist/template/rule-engine/context.js';

/** Test-only definition registered alongside the built-ins. */
export const extra = defineRule({
  id: 'extra',
  defaults: 'off',
  strict: 'warn',

  create(_, report) {
    return {
      binding({document, binding}) {
        if (!binding.nameRange || binding.kind !== 'property') return;
        // Two checks of the same location should yield one diagnostic.
        for (let i = 0; i < 2; i++)
          report({document, range: binding.nameRange, message: 'extra'});
      },
      value({document, range}, facts) {
        if (
          facts.kind === 'attribute' &&
          facts.sources.some((source) => source.flags & TypeFlags.Null)
        )
          report({document, range, message: 'extra nullable'});
      },
    };
  },
});
