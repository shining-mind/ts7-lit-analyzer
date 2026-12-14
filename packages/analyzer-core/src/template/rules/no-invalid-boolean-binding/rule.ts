import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-boolean-binding',
  defaults: 'error',
  strict: 'error',

  create({checks}, report) {
    return {
      async value({document, range, name}, facts) {
        if (facts.kind !== 'toggle') {
          return;
        }

        const accepts = facts.target
          ? facts.acceptsBoolean
          : facts.conversion === 'Boolean';
        if (accepts) {
          return;
        }

        const targetTypeText = facts.target
          ? await checks.checker.typeToString(facts.target)
          : 'string';
        report({
          document,
          range,
          targetTypeText,
          message: `Boolean binding '${name}' targets a non-boolean attribute.`,
        });
      },
    };
  },
});
