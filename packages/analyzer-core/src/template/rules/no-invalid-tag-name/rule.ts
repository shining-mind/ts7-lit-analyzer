import {validTag} from '../../semantics/declarations.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-invalid-tag-name',
  defaults: 'error',
  strict: 'error',

  create(_, report) {
    return {
      registration({tag, range}) {
        if (!validTag(tag)) {
          report({range, message: `Invalid custom element name '${tag}'.`});
        }
      },
    };
  },
});
