import {structuredValueFlags} from '../../semantics/attributes.js';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-complex-attribute-binding',
  defaults: 'error',
  strict: 'error',

  attribute({document, range, name}, {objectTarget, sources, text, target}) {
    if (target.conversion === 'Boolean') {
      return;
    }

    const structuredSource = sources.some(
      (source) => source.flags & structuredValueFlags
    );
    if (structuredSource || (objectTarget && (sources.length || text.length))) {
      return {
        document,
        range,
        message: `Use a property binding for complex values of '${name}'.`,
      };
    }

    return undefined;
  },
});
