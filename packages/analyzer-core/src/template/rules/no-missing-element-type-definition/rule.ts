import {
  hasLocalTypeParameters,
  isGlobalTypeRegistration,
} from '../../semantics/declarations.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-missing-element-type-definition',
  defaults: 'off',
  strict: 'off',

  create({targets, checks, fileName}, report) {
    return {
      async registration(entry) {
        const {tag, range} = entry;
        if (
          !isGlobalTypeRegistration(entry, fileName) ||
          targets.conflict(tag)
        ) {
          return;
        }

        const {checker} = checks;
        const map = await targets.elementMap();
        if (!map) {
          return;
        }

        const declared = await checker.getTypeOfPropertyOfType(map, tag);
        const instance = await targets.instance(tag);
        if (!instance || instance.isErrorType() || declared?.isErrorType()) {
          return;
        }

        if (!declared && (await hasLocalTypeParameters(instance))) {
          return;
        }

        // An open instance need not be assignable to its specialization.
        // A map reference to that class already establishes registration.
        if (
          instance.isClassOrInterface() &&
          declared?.isTypeReference() &&
          !declared.isClassOrInterface() &&
          (await declared.getTarget()).id === instance.id
        ) {
          return;
        }

        if (
          !declared ||
          !(await checker.isTypeAssignableTo(instance, declared))
        ) {
          report({
            range,
            message: `Declare '${tag}' in the global HTMLElementTagNameMap.`,
          });
        }
      },
    };
  },
});
