import {analyzeSelection} from '../analysis.js';
import type {CliOptions} from '../command.js';
import {configure} from '../options.js';
import {renderReport} from '../report.js';
import {findConfig} from '../selection.js';

export async function check(
  inputs: string[],
  options: CliOptions
): Promise<void> {
  const cwd = process.cwd();
  const config = configure(findConfig(cwd, options.project), options);
  config.log(
    'debug',
    'Project ' +
      config.project +
      ' configuration ' +
      config.source +
      ' profile ' +
      (config.options.strict ? 'strict' : 'default')
  );
  if (config.disabled) {
    console.error('Analysis disabled by ' + config.source);
    process.exitCode = options.failOnIncomplete ? 1 : 0;
    return;
  }
  const report = await analyzeSelection(cwd, inputs, config, options);
  const failed =
    report.failures?.length ||
    report.diagnostics.some((item) => item.severity === 'error');
  const output = await renderReport(
    report,
    cwd,
    config.inputs ? {...options, color: false} : options
  );
  if (config.inputs) await config.inputs.publish(output + '\n');
  else console.log(output);
  process.exitCode = failed ? 1 : 0;
}
