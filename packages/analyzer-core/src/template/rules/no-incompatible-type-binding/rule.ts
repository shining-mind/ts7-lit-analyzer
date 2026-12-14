import {defineRule} from '../../rule-engine/context.js';
import {TypeFlags} from 'typescript/async';

export const rule = defineRule({
  id: 'no-incompatible-type-binding',
  defaults: 'error',
  strict: 'error',

  create({checks}, report) {
    return {
      async value({document, range, name}, facts) {
        const location = {document, range};
        switch (facts.kind) {
          case 'directive':
            if (facts.outcome === 'bad-payload')
              report({
                ...location,
                message:
                  'The directive requires text, a removal value or a skipped write.',
              });
            return;
          case 'element':
            if (
              facts.sources.some(
                (source) => !(source.flags & (TypeFlags.Never | TypeFlags.Any))
              )
            )
              report({
                ...location,
                message: 'An element binding requires a directive.',
              });
            return;
          case 'attribute':
            if (facts.primary === 'type')
              report({
                ...location,
                message: `Incompatible attribute value for '${name}'.`,
              });
            return;
          case 'property':
          case 'toggle': {
            if (!facts.incompatible) return;
            const [sourceTypeText, targetTypeText] = await checks.describe(
              facts.incompatible,
              facts.target ?? (await checks.checker.getBooleanType())
            );

            report({
              ...location,
              sourceTypeText,
              targetTypeText,
              message:
                facts.kind === 'toggle'
                  ? `Type '${sourceTypeText}' is not assignable to 'boolean | null | undefined'.`
                  : `Type '${sourceTypeText}' is not assignable to '${targetTypeText}'.`,
            });
          }
        }
      },
    };
  },
});
