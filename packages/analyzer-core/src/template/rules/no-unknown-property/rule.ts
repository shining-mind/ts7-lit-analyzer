import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-property',
  defaults: 'off',
  strict: 'warn',

  create({targets}, report) {
    return {
      async write({document, binding, name, range, tag}) {
        if (binding.kind !== 'property') {
          return;
        }

        if (
          (await targets
            .forNamespace(binding.namespace)
            .property(tag, name)) === 'unknown-template-member'
        ) {
          report({
            document,
            range,
            message: `Unknown property '${name}' on <${tag}>.`,
          });
        }
      },
    };
  },
});
