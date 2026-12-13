import {Command, Option} from 'commander';
import {analyzerPackageVersion} from '@ts7-lit-analyzer/analyzer-core';
import {check} from './commands/check.js';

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
    .addHelpText(
      'after',
      '\nExit codes: 0 no errors, 1 binding errors, 2 usage or execution failure.'
    )
    .exitOverride();

  command.action(check);
  return command;
}

export type CliOptions = ReturnType<ReturnType<typeof createCommand>['opts']>;
