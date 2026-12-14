import {TypeFlags} from 'typescript/async';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-nullable-attribute-binding',
  defaults: 'error',
  strict: 'error',

  attribute({document, range}, {sources}) {
    const nullish = TypeFlags.Null | TypeFlags.Undefined | TypeFlags.Void;
    if (sources.some((source) => source.flags & nullish)) {
      return {
        document,
        range,
        message:
          'Null and undefined commit empty text. Use nothing to remove the attribute.',
      };
    }
    return undefined;
  },
});
