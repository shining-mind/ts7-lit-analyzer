import {TypeFlags, isLiteralType, type Type} from 'typescript/async';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-boolean-in-attribute-binding',
  defaults: 'error',
  strict: 'error',

  attribute({document, range, name, binding}, {target, text, sources, finite}) {
    if (target.conversion === 'Boolean') {
      const explicitPresence = (source: Type) =>
        binding.shape === 'expression-only' &&
        isLiteralType(source) &&
        source.value === '';
      if (
        text.every((value) => value === '') &&
        sources.every(explicitPresence)
      ) {
        return;
      }

      return {
        document,
        range,
        message: `Use ?${name} with a boolean expression to toggle the attribute.`,
      };
    }

    if (
      target.acceptsBooleanText ||
      !sources.some(
        (source) =>
          source.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)
      )
    ) {
      return;
    }

    let message: string;
    if (target.conversion === 'Number') {
      message = `Use a numeric value for '${name}' instead of a boolean.`;
    } else if (finite) {
      message = `Use an allowed value for '${name}' instead of a boolean.`;
    } else {
      message = `Serialize the boolean value for '${name}' explicitly as text.`;
    }

    return {document, range, message};
  },
});
