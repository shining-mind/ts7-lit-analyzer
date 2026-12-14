import {analyzeProject} from '../analysis.js';
import type {CliOptions} from '../command.js';
import {renderReport} from '../report.js';

export async function check(
  inputs: string[],
  options: CliOptions
): Promise<void> {
  const cwd = process.cwd();
  const report = await analyzeProject(cwd, inputs, options.project);
  console.log(await renderReport(report, cwd, options));
  process.exitCode = report.diagnostics.some(
    (item) => item.severity === 'error'
  )
    ? 1
    : 0;
}
