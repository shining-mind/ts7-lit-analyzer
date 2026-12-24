import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {outputFormat, render, type Report} from './report.js';

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function series(value: unknown) {
  return (
    record(value) &&
    Array.isArray(value.samples) &&
    record(value.summary) &&
    record(value.observations)
  );
}

export function readReport(input: string): Report {
  const value: unknown = JSON.parse(input);
  if (
    !record(value) ||
    (value.schemaVersion !== 1 && value.schemaVersion !== 2)
  )
    throw new Error('Expected performance report schemaVersion 1 or 2');
  if (
    !Array.isArray(value.command) ||
    !value.command.every((arg) => typeof arg === 'string') ||
    !Array.isArray(value.selection) ||
    !value.selection.every(
      (item) =>
        record(item) &&
        typeof item.name === 'string' &&
        typeof item.workload === 'string' &&
        typeof item.selected === 'boolean' &&
        typeof item.reason === 'string'
    ) ||
    !record(value.results) ||
    !Object.values(value.results).every(
      (result) =>
        record(result) &&
        typeof result.status === 'string' &&
        [
          'failed',
          'skipped',
          'measured',
          'stable',
          'inconclusive',
          'improved',
          'regression',
        ].includes(result.status) &&
        typeof result.reason === 'string' &&
        Array.isArray(result.attempts) &&
        result.attempts.every(
          (item) =>
            record(item) &&
            series(item.head) &&
            (item.base === undefined || series(item.base))
        )
    )
  ) {
    throw new Error('Invalid performance report');
  }
  return value as Report;
}

if (import.meta.main) {
  try {
    const {values, positionals} = parseArgs({
      allowPositionals: true,
      options: {
        format: {type: 'string'},
        verbose: {type: 'boolean'},
        help: {type: 'boolean'},
      },
    });
    const usage =
      'pnpm perf:report [file.json | -] [--format json|markdown|terminal] [--verbose]';
    if (values.help) console.log(usage);
    else {
      if (
        positionals.length > 1 ||
        (!positionals.length && process.stdin.isTTY)
      )
        throw new Error(usage);
      const format = outputFormat(values.format, false);
      const [path = '-'] = positionals;
      const report = readReport(readFileSync(path === '-' ? 0 : path, 'utf8'));
      console.log(render(report, format, values.verbose));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
