import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-attribute-name',
  defaults: 'error',
  strict: 'error',
  requires: ['configurations'],
  create(_, report) {
    return {
      configuration({config}) {
        const {attribute} = config;
        if (!('name' in attribute)) {
          return;
        }

        if (
          attribute.name &&
          !attribute.name.includes('\0') &&
          !/[\s"'>/=]/.test(attribute.name)
        ) {
          return;
        }

        report({
          range:
            config.options.find((option) => option.name === 'attribute')
              ?.range ?? config.range,
          message: `Invalid attribute name '${attribute.name}'.`,
        });
      },
    };
  },
});
