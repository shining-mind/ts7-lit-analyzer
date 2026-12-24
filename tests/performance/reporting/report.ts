import type {environment} from '../trials.js';
import type {Result} from '../runner/execute.js';
import type {Selection} from '../types.js';
import {formatted} from './formatted.js';

export type Report = {
  schemaVersion: 1 | 2;
  command: string[];
  environment?: ReturnType<typeof environment>;
  selection: Selection[];
  inputs?: Record<string, unknown>;
  results: Record<string, Result>;
  error?: string;
};

export type Format = 'json' | 'markdown' | 'terminal';

export function outputFormat(
  format: string | undefined,
  json: boolean | undefined,
  interactive = process.stdout.isTTY
): Format {
  if (json && format && format !== 'json')
    throw new Error('Choose --json or --format ' + format);
  if (format === undefined) return !json && interactive ? 'terminal' : 'json';
  if (format === 'json' || format === 'markdown' || format === 'terminal')
    return format;
  throw new Error('Choose --format json, markdown or terminal');
}

export function render(report: Report, format: Format, verbose = false) {
  return format === 'json'
    ? JSON.stringify(report)
    : formatted(report, format === 'markdown', verbose);
}

export function exitCode(report: Report) {
  return report.error ||
    Object.values(report.results).some((result) => result.status === 'failed')
    ? 1
    : 0;
}
