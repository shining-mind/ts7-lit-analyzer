import type {BuiltinRuleId} from '../template/rules/builtins.js';
import type {RuleLevel} from '../template/rule-engine/policy.js';
import {ProfileError, record, type Settings} from './config.js';

export {projectSettings, record, type Settings} from './config.js';
export type {ProjectFiles} from './base-config.js';

// Keep the shared rule list exhaustive. CSS has no validator yet.
const aliases = {
  'no-invalid-css': undefined,
  'no-unknown-event': 'checkUnknownEvents',
  'no-unknown-tag-name': 'skipUnknownTags',
  'no-unknown-attribute': 'skipUnknownAttributes',
  'no-unknown-property': 'skipUnknownProperties',
  'no-unknown-slot': 'skipUnknownSlots',
  'no-missing-import': 'skipMissingImports',
  'no-invalid-boolean-binding': 'skipTypeChecking',
  'no-noncallable-event-binding': 'skipTypeChecking',
  'no-boolean-in-attribute-binding': 'skipTypeChecking',
  'no-complex-attribute-binding': 'skipTypeChecking',
  'no-nullable-attribute-binding': 'skipTypeChecking',
  'no-incompatible-type-binding': 'skipTypeChecking',
  'no-incompatible-property-type': 'skipTypeChecking',
  'no-expressionless-property-binding': undefined,
  'no-invalid-attribute-name': undefined,
  'no-invalid-directive-binding': undefined,
  'no-invalid-tag-name': undefined,
  'no-legacy-attribute': undefined,
  'no-missing-element-type-definition': undefined,
  'no-property-visibility-mismatch': undefined,
  'no-unclosed-tag': undefined,
  'no-unintended-mixed-binding': undefined,
} satisfies Record<BuiltinRuleId, string | undefined>;

export const ruleAliases = Object.values(aliases);
export const ruleIds = Object.keys(aliases) as BuiltinRuleId[];

export function ruleLevel(id: string, input: unknown, cli = false): RuleLevel {
  const raw = Array.isArray(input) && input.length === 1 ? input[0] : input;
  if (
    raw === 'off' ||
    raw === false ||
    raw === 0 ||
    (cli && (raw === 'false' || raw === '0'))
  )
    return 'off';
  if (
    raw === 'on' ||
    raw === 'warning' ||
    raw === 'warn' ||
    raw === true ||
    raw === 1 ||
    (cli && (raw === 'true' || raw === '1'))
  )
    return 'warn';
  if (raw === 'error' || raw === 2 || (cli && raw === '2')) return 'error';
  const reason = 'Invalid level for rules.' + id;
  throw new ProfileError(reason, reason + ': ' + JSON.stringify(input));
}

export function ruleProfile(settings: Settings) {
  const strict = booleanOption(settings, 'strict');
  const result: Partial<Record<BuiltinRuleId, RuleLevel>> = {};
  for (const id of ruleIds) {
    const key = aliases[id];
    if (key && booleanOption(settings, key))
      result[id] = key === 'checkUnknownEvents' ? 'warn' : 'off';
  }
  if (settings.rules !== undefined) {
    for (const [id, value] of Object.entries(record(settings.rules, 'rules'))) {
      if (!Object.hasOwn(aliases, id) || id === 'no-invalid-css')
        throw new ProfileError(
          'Unsupported rule in rules',
          'Unsupported rule rules.' + id
        );
      result[id as BuiltinRuleId] = ruleLevel(id, value);
    }
  }
  return {strict, rules: result};
}

export function booleanOption(settings: Settings, key: string) {
  const value = settings[key];
  if (value === undefined) return false;
  if (typeof value !== 'boolean')
    throw new ProfileError(key + ' must be boolean');
  return value;
}
