import {ReportDestination} from './output.js';
import type {
  BuiltinRuleId,
  RuleLevel,
  TemplateAnalysisOptions,
} from '@ts7-lit-analyzer/analyzer-core';
import {Option} from 'commander';
import {readSettings, record, type Settings} from './config.js';
import {htmlData} from './html-data.js';
import type {CliOptions} from './command.js';

// Keep the CLI allowlist exhaustive. CSS has no validator yet.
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

const keys = new Set([
  'name',
  'disable',
  'strict',
  'logging',
  'securitySystem',
  'rules',
  'htmlTemplateTags',
  'cssTemplateTags',
  'globalTags',
  'globalAttributes',
  'globalEvents',
  'externalHtmlTagNames',
  'customHtmlData',
  ...Object.values(aliases),
]);
const ids = Object.keys(aliases) as BuiltinRuleId[];

function level(id: string, input: unknown, cli = false): RuleLevel {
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
  throw new Error(
    'Invalid level for rules.' + id + ': ' + JSON.stringify(input)
  );
}

export const ruleOptions = ids
  .filter((id) => id !== 'no-invalid-css')
  .map((id) => ({
    id,
    option: new Option('--rules.' + id + ' <level>')
      .hideHelp()
      .argParser((value) => level(id, value, true)),
  }));

function rules(settings: Settings, flags: CliOptions) {
  const result: Partial<Record<BuiltinRuleId, RuleLevel>> = {};
  for (const id of ids) {
    const key = aliases[id];
    if (key && booleanOption(settings, key))
      result[id] = key === 'checkUnknownEvents' ? 'warn' : 'off';
  }
  if (settings.rules !== undefined) {
    for (const [id, value] of Object.entries(record(settings.rules, 'rules'))) {
      if (!Object.hasOwn(aliases, id) || id === 'no-invalid-css')
        throw new Error('Unsupported rule rules.' + id);
      result[id as BuiltinRuleId] = level(id, value);
    }
  }
  for (const {id, option} of ruleOptions) {
    const value: unknown = Reflect.get(flags, option.attributeName());
    if (value !== undefined) result[id] = level(id, value);
  }
  return result;
}

function booleanOption(settings: Settings, key: string) {
  const value = settings[key];
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new Error(key + ' must be boolean');
  return value;
}

function tags(settings: Settings, key: string): string[] {
  const value = settings[key];
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    !value.every(
      (tag) =>
        typeof tag === 'string' &&
        /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*(?:\.[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)*$/u.test(
          tag
        )
    )
  ) {
    throw new Error(
      key + ' must be an array of simple or dotted template names'
    );
  }
  return value;
}

const levels = ['off', 'error', 'warn', 'debug', 'verbose'];

export function configure(project: string, flags: CliOptions) {
  const inputs =
    flags.outFile === undefined
      ? undefined
      : new ReportDestination(flags.outFile);
  let source = project;
  try {
    const {file, settings} = readSettings(project, inputs);
    source = file;
    for (const key of Object.keys(settings)) {
      if (!keys.has(key))
        throw new Error('Unsupported ts7-lit-analyzer option ' + key);
    }
    if (
      settings.securitySystem !== undefined &&
      settings.securitySystem !== 'off'
    ) {
      throw new Error(
        'Unsupported securitySystem ' +
          String(settings.securitySystem) +
          '. Only "off" is supported.'
      );
    }
    const logging = settings.logging === undefined ? 'off' : settings.logging;
    if (typeof logging !== 'string' || !levels.includes(logging))
      throw new Error('Unsupported logging level ' + String(logging));
    const verbosity = Math.max(
      levels.indexOf(logging),
      flags.debug ? levels.indexOf('debug') : 0
    );
    const strict = booleanOption(settings, 'strict');
    const htmlTemplateTags = tags(settings, 'htmlTemplateTags');
    const cssTemplateTags = tags(settings, 'cssTemplateTags');
    if (htmlTemplateTags.some((tag) => cssTemplateTags.includes(tag)))
      throw new Error('htmlTemplateTags and cssTemplateTags overlap');
    const options: TemplateAnalysisOptions = {
      strict: flags.strict ?? strict,
      rules: rules(settings, flags),
      htmlTemplateTags,
      cssTemplateTags,
      htmlData: htmlData(settings, file, inputs),
    };
    return {
      project,
      inputs,
      source,
      options,
      disabled: booleanOption(settings, 'disable'),
      log(level: 'warn' | 'debug' | 'verbose', message: string) {
        if (verbosity >= levels.indexOf(level))
          console.error('[' + level + '] ' + message);
      },
    };
  } catch (error) {
    throw new Error(
      project +
        (project === source ? '' : ' (from ' + source + ')') +
        ': ' +
        String(error),
      {cause: error}
    );
  }
}

export type Configuration = ReturnType<typeof configure>;
