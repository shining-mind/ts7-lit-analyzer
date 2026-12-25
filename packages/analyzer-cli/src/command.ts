import {Command, Option} from 'commander';
import {analyzerPackageVersion} from '@ts7-lit-analyzer/analyzer-core';
import {check} from './commands/check.js';

import {ruleOptions} from './options.js';

function budget(text: string) {
  if (!/^(?:-1|[0-9]+)$/.test(text) || !Number.isSafeInteger(Number(text)))
    throw new Error('--max-warnings expects -1 or a nonnegative safe integer');
  return Number(text);
}

export function createCommand() {
  const command = new Command()
    .name('ts7-lit-analyzer')
    .description('Check Lit bindings in one TypeScript project.')
    .version(`ts7-lit-analyzer ${analyzerPackageVersion}`)
    .argument('[inputs...]', 'files, directories or globs (default: .)')
    .option(
      '--project <path>',
      'configuration file or directory (default: nearest tsconfig.json)'
    )
    .addOption(
      new Option('--format <format>', 'report format')
        .choices(['code', 'list', 'markdown'] as const)
        .default('code')
    )
    .option('--no-color', 'disable ANSI styling')
    .option('--strict', 'use the strict rule profile')
    .option('--no-strict', 'use the default rule profile')
    .option('--quiet', 'hide warning details without changing counts')
    .option(
      '--show-incomplete',
      'include coverage issue details in code reports'
    )
    .option('--max-warnings <N>', 'warning budget (-1 for unlimited)', budget)
    .option('--fail-on-incomplete', 'fail on incomplete or disabled analysis')
    .option('--fail-fast', 'stop at the first failing file boundary')
    .option(
      '--out-file <path>',
      'replace a report file instead of writing to stdout'
    )
    .option(
      '--debug',
      'log project, profile, selection and stop reason to stderr'
    )
    .addHelpText(
      'after',
      '\nUse --rules.<id> <off|warn|error> to override tsconfig settings, e.g. --rules.no-unknown-event warn.\nLegacy --outFile, --maxWarnings and --failFast are unsupported.\nExit codes: 0 passed, 1 policy failure, 2 usage or execution failure.'
    )
    .exitOverride();

  for (const {option} of ruleOptions) command.addOption(option);
  command.action(check);
  return command;
}

export type CliOptions = ReturnType<ReturnType<typeof createCommand>['opts']>;
