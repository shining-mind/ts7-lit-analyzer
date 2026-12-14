import {TypeFlags, isLiteralType, type Type} from 'typescript/async';
import {defineRule} from '../../rule-engine/context.js';

export const rule = defineRule({
  id: 'no-boolean-in-attribute-binding',
  defaults: 'error',
  strict: 'error',

  attribute({document, range, name, binding}, {target, text, sources}) {
    let usesBoolean: boolean;
    if (target.conversion === 'Boolean') {
      const explicitPresence = (source: Type) =>
        binding.shape === 'expression-only' &&
        isLiteralType(source) &&
        source.value === '';
      usesBoolean =
        text.some((value) => value !== '') ||
        sources.some((source) => !explicitPresence(source));
    } else {
      usesBoolean =
        !target.acceptsBooleanText &&
        sources.some(
          (source) =>
            source.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)
        );
    }

    if (!usesBoolean) {
      return;
    }

    return {
      document,
      range,
      message: `Check boolean presence with ?${name} or serialize the value explicitly.`,
    };
  },
});
