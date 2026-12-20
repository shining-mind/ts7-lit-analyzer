import {TypeFlags, isLiteralType} from 'typescript/async';
import {defineRule} from '../../rule-engine/context.js';
import type {AttributeFacts} from '../../semantics/attributes.js';

export const rule = defineRule({
  id: 'no-incompatible-type-binding',
  defaults: 'error',
  strict: 'error',

  attribute({document, range, name}, facts) {
    if (facts.target.conversion === 'Boolean') {
      return;
    }

    const incompatible = facts.comparisons.some(({assignable}) => !assignable);
    const invalidText = facts.text.some((text) => !acceptsText(facts, text));
    const broadValue = facts.dynamic.some(
      (source) =>
        facts.finite ||
        (facts.target.conversion === 'Number' &&
          !(source.flags & TypeFlags.Number))
    );

    if (incompatible || invalidText || broadValue) {
      return {
        document,
        range,
        message: `Incompatible attribute value for '${name}'.`,
      };
    }

    return undefined;
  },

  create({checks}, report) {
    return {
      async value({document, range}, facts) {
        const location = {document, range};
        switch (facts.kind) {
          case 'directive':
            for (const payload of facts.payloads) {
              if (payload.flags & (TypeFlags.Null | TypeFlags.Undefined)) {
                continue;
              }

              const text = await checks.checker.getStringType();
              if (!(await checks.checker.isTypeAssignableTo(payload, text))) {
                report({
                  ...location,
                  message:
                    'The directive requires text, a removal value or a skipped write.',
                });
                return;
              }
            }
            return;
          case 'element':
            if (
              facts.sources.some(
                (source) => !(source.flags & (TypeFlags.Never | TypeFlags.Any))
              )
            ) {
              report({
                ...location,
                message: 'An element binding requires a directive.',
              });
            }
            return;
          case 'property':
            for (const source of facts.sources) {
              if (
                !(await checks.checker.isTypeAssignableTo(source, facts.target))
              ) {
                const [sourceTypeText, targetTypeText] = await checks.describe(
                  source,
                  facts.target
                );
                report({
                  ...location,
                  sourceTypeText,
                  targetTypeText,
                  message: `Type '${sourceTypeText}' is not assignable to '${targetTypeText}'.`,
                });
                return;
              }
            }
            return;
          case 'toggle': {
            const invalid = facts.inputs.find(
              ({compatibility}) => compatibility === 'incompatible-source'
            );
            if (!invalid) {
              return;
            }

            const target =
              facts.target ?? (await checks.checker.getBooleanType());
            const [sourceTypeText, targetTypeText] = await checks.describe(
              invalid.source,
              target
            );
            report({
              ...location,
              sourceTypeText,
              targetTypeText,
              message: `Type '${sourceTypeText}' is not assignable to 'boolean | null | undefined'.`,
            });
          }
        }
      },
    };
  },
});

function acceptsText({target, finite, present}: AttributeFacts, text: string) {
  const value = target.conversion === 'Number' ? Number(text) : text;
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return false;
  }

  if (target.keywords) {
    const keyword = target.asciiCaseInsensitive
      ? text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
      : text;
    return target.keywords.has(keyword);
  }

  return (
    !finite ||
    present.some((item) => isLiteralType(item) && item.value === value)
  );
}
