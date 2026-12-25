import {
  hasLocalTypeParameters,
  isGlobalTypeRegistration,
} from '../../semantics/declarations.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-missing-generic-element-type-definition',
  defaults: 'error',
  strict: 'error',

  create({targets, fileName}, report) {
    return {
      async registration(entry) {
        const {tag, range} = entry;
        if (
          !isGlobalTypeRegistration(entry, fileName) ||
          !targets.component(tag)
        ) {
          return;
        }

        const map = await targets.elementMap();
        if (!map || (await map.getProperty(tag))) {
          return;
        }

        const instance = await targets.instance(tag);
        if (instance && (await hasLocalTypeParameters(instance))) {
          report({
            range,
            message: `Generic element '${tag}' requires a global HTMLElementTagNameMap entry. Without it, the analyzer cannot determine the type arguments and check property bindings.`,
          });
        }
      },
    };
  },
});
