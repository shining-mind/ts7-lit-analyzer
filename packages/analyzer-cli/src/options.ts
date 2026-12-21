import {ReportDestination} from './output.js';
import type {TemplateAnalysisOptions} from '@ts7-lit-analyzer/analyzer-core';
import {
  booleanOption,
  ruleProfile,
  ruleLevel,
  ruleIds,
  ruleAliases,
  type Settings,
} from '@ts7-lit-analyzer/analyzer-core/project-settings';
import {Option} from 'commander';
import {readSettings} from './config.js';
import {htmlData} from './html-data.js';
import type {CliOptions} from './command.js';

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
  ...ruleAliases,
]);
export const ruleOptions = ruleIds
  .filter((id) => id !== 'no-invalid-css')
  .map((id) => ({
    id,
    option: new Option('--rules.' + id + ' <level>')
      .hideHelp()
      .argParser((value) => ruleLevel(id, value, true)),
  }));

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
    const {strict, rules} = ruleProfile(settings);
    for (const {id, option} of ruleOptions) {
      const value: unknown = Reflect.get(flags, option.attributeName());
      if (value !== undefined) rules[id] = ruleLevel(id, value);
    }
    const htmlTemplateTags = tags(settings, 'htmlTemplateTags');
    const cssTemplateTags = tags(settings, 'cssTemplateTags');
    if (htmlTemplateTags.some((tag) => cssTemplateTags.includes(tag)))
      throw new Error('htmlTemplateTags and cssTemplateTags overlap');
    const options: TemplateAnalysisOptions = {
      strict: flags.strict ?? strict,
      rules,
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
