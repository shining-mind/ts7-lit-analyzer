import {analyzeSelection} from '../analysis.js';
import type {CliOptions} from '../command.js';
import {configure} from '../options.js';
import {evaluatePolicy} from '../outcome.js';
import {publishStdout} from '../output.js';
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
    process.exitCode = evaluatePolicy('disabled', options).status;
    return;
  }

  const report = await analyzeSelection(cwd, inputs, config, options);
  const output = await renderReport(
    report,
    cwd,
    config.inputs ? {...options, color: false} : options
  );

  if (config.inputs) {
    await config.inputs.publish(output + '\n');
  } else {
    await publishStdout(process.stdout, output + '\n');
  }

  process.exitCode = report.outcome.status;
}
