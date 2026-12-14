import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-legacy-attribute',
  defaults: 'off',
  strict: 'off',

  create(_, report) {
    return {
      binding({document, syntax, name, range}) {
        if (syntax === 'legacy')
          report({
            document,
            range,
            message: `Use Lit binding syntax for '${name}'.`,
          });
      },
    };
  },
});
