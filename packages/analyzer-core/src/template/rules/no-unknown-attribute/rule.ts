import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-unknown-attribute',
  defaults: 'off',
  strict: 'warn',

  create({targets}, report) {
    return {
      async binding({document, syntax, binding, name, range, tag}) {
        if (
          syntax !== 'valid' ||
          (binding.kind !== 'attribute' && binding.kind !== 'boolean-attribute')
        )
          return;
        if ((await targets.attribute(tag, name)).kind === 'missing')
          report({
            document,
            range,
            message: `Unknown attribute '${name}' on <${tag}>.`,
          });
      },
    };
  },
});
