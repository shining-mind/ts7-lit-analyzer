import {validTag} from '../../semantics/declarations.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-missing-element-type-definition',
  defaults: 'off',
  strict: 'off',

  create({targets, checks, fileName}, report) {
    return {
      async registration({tag, range, global}) {
        if (
          !validTag(tag) ||
          !global ||
          !/\.[cm]?tsx?$/.test(fileName) ||
          targets.conflict(tag)
        ) {
          return;
        }

        const {checker} = checks;
        const map = await targets.global('HTMLElementTagNameMap');
        if (!map) {
          return;
        }

        const declared = await checker.getTypeOfPropertyOfType(map, tag);
        const instance = await targets.instance(tag);
        if (!instance || instance.isErrorType() || declared?.isErrorType()) {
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
