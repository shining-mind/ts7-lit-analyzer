import type {
  RuleContext,
  RuleDefinition,
  RuleLevel,
  Finding,
} from './policy.js';

function rule<const Id extends string>(
  id: Id,
  defaults: RuleLevel,
  strict: RuleLevel
): RuleDefinition & {id: Id} {
  return {
    id,
    defaults,
    strict,
    check(context, report) {
      for (const finding of context.candidates.get(id) ?? []) report(finding);
    },
  };
}

export const builtins = [
  rule('no-boolean-in-attribute-binding', 'error', 'error'),
  rule('no-complex-attribute-binding', 'error', 'error'),
  rule('no-expressionless-property-binding', 'error', 'error'),
  rule('no-incompatible-property-type', 'warn', 'error'),
  rule('no-incompatible-type-binding', 'error', 'error'),
  rule('no-invalid-attribute-name', 'error', 'error'),
  rule('no-invalid-boolean-binding', 'error', 'error'),
  {id: 'no-invalid-css', defaults: 'warn', strict: 'error'},
  rule('no-invalid-directive-binding', 'error', 'error'),
  rule('no-invalid-tag-name', 'error', 'error'),
  rule('no-legacy-attribute', 'off', 'off'),
  rule('no-missing-element-type-definition', 'off', 'off'),
  rule('no-missing-import', 'off', 'warn'),
  rule('no-noncallable-event-binding', 'error', 'error'),
  rule('no-nullable-attribute-binding', 'error', 'error'),
  rule('no-property-visibility-mismatch', 'off', 'warn'),
  rule('no-unclosed-tag', 'warn', 'error'),
  rule('no-unintended-mixed-binding', 'warn', 'warn'),
  rule('no-unknown-attribute', 'off', 'warn'),
  rule('no-unknown-event', 'off', 'off'),
  rule('no-unknown-property', 'off', 'warn'),
  rule('no-unknown-slot', 'off', 'warn'),
  rule('no-unknown-tag-name', 'off', 'warn'),
] as const satisfies readonly RuleDefinition[];

export type BuiltinRuleId = (typeof builtins)[number]['id'];

/** Select the cause before filtering by severity. Shared semantic work runs once per part. */
export function candidate(
  context: RuleContext,
  id: BuiltinRuleId,
  finding: Finding
) {
  if (!context.enabled(id)) return;
  const bucket = context.candidates.get(id);
  if (bucket) bucket.push(finding);
  else context.candidates.set(id, [finding]);
}
