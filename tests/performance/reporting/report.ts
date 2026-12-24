import type {environment} from '../trials.js';
import type {Result} from '../runner/execute.js';
import type {Selection} from '../types.js';

export type Report = {
  command: string[];
  environment?: ReturnType<typeof environment>;
  selection: Selection[];
  inputs?: Record<string, unknown>;
  results: Record<string, Result>;
  error?: string;
};

function concise(value: number | undefined | null) {
  return value == null ? null : Number(value.toFixed(4));
}

function terminal(name: string, result: Result) {
  console.log(name, result.status, result.reason);
  for (const [index, attempt] of result.attempts.entries()) {
    const {head, base, metrics} = attempt;
    if (result.attempts.length > 1) console.log('Series', index + 1);
    const rows = Object.entries(head.summary).map(([operation, stats]) => {
      const before = base?.summary[operation];
      const change = metrics?.[operation];
      return {
        operation,
        ...(before && {
          baseMs: concise(before.medianMs),
          baseMAD: concise(before.madMs),
          baseP95: concise(before.p95Ms),
        }),
        medianMs: concise(stats.medianMs),
        MAD: concise(stats.madMs),
        p95Ms: concise(stats.p95Ms),
        ...(change && {
          pairedMs: concise(change.deltaMs),
          'paired%': concise(change.deltaPercent),
          'p95%': concise(change.tailPercent),
          signal: change.status,
        }),
      };
    });
    if (rows.length) console.table(rows);
    for (const [side, series] of Object.entries({base, head})) {
      if (!series) continue;
      if (series.samples.length)
        console.log(
          side,
          series.samples.length,
          'sessions',
          Object.fromEntries(
            Object.entries(series.samples[0]).map(([key, values]) => [
              key,
              values.length,
            ])
          )
        );
      if (Object.keys(series.observations).length) {
        console.log(side, 'observations');
        console.dir(series.observations, {depth: null, maxArrayLength: 20});
      }
    }
  }
}

export function printReport(report: Report, json: boolean) {
  if (json) {
    console.log(JSON.stringify(report));
    return;
  }
  console.log(report.command.join(' '));
  if (report.environment) console.log(report.environment);
  if (report.inputs) console.dir(report.inputs, {depth: 3});
  for (const item of report.selection) {
    console.log(item.selected ? 'run' : 'skip', item.name, '—', item.reason);
  }
  for (const [name, result] of Object.entries(report.results)) {
    if (result.status !== 'skipped') terminal(name, result);
  }
  if (report.error) console.error(report.error);
}

export function exitCode(report: Report) {
  return report.error ||
    Object.values(report.results).some((result) => result.status === 'failed')
    ? 1
    : 0;
}
