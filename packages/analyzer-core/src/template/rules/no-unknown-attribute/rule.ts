import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-attribute',
  defaults: 'off',
  strict: 'warn',

  create({targets}, report) {
    return {
      async write({document, binding, name, range, tag}) {
        if (
          binding.kind !== 'attribute' &&
          binding.kind !== 'boolean-attribute'
        ) {
          return;
        }

        if (
          (await targets.forNamespace(binding.namespace).attribute(tag, name))
            .kind === 'missing'
        ) {
          report({
            document,
            range,
            message: `Unknown attribute '${name}' on <${tag}>.`,
          });
        }
      },
    };
  },
});
