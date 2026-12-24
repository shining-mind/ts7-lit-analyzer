import assert from 'node:assert/strict';

import {summarize} from './statistics.js';

type ImportEdit = {inSlot?: boolean; latency: number | null; apply: number};
export type ImportTrial = {
  work: unknown[];
  edits: ImportEdit[];
  interval: number;
  kind: string;
  elapsed: number;
  tree?: {ms?: number} | null;
  hostMs?: number;
  longest: number;
};
type ImportRun = {mode: string; trials?: ImportTrial[]};
export type ImportInput = {runs: ImportRun[]};

const rounded = (n: number | undefined) =>
  n !== undefined && Number.isFinite(n) ? n.toFixed(1) : '–';

/** Preserve every slot. A missed marker is not a zero-latency result. */
export function summarizeImports(inputs: ImportInput[]) {
  const trials = new Map<string, ImportTrial[]>();
  for (const {runs} of inputs) {
    for (const run of runs) {
      assert.ok(run.trials?.length, 'Expected --intervals or --control data');
      for (const trial of run.trials) {
        assert.equal(trial.work.length, 0, 'Keep --work separate from timing');
        assert.ok(
          trial.edits.length &&
            trial.edits.every(
              (e) =>
                typeof e.inSlot === 'boolean' &&
                (Number.isFinite(e.latency) ||
                  (!e.inSlot && e.latency === null))
            ),
          'Incomplete delivery data'
        );
        const key = [trial.interval, trial.kind, run.mode].join(' | ');
        const group = trials.get(key) ?? [];
        group.push(trial);
        trials.set(key, group);
      }
    }
  }

  const rows = [
    '| Interval | Import | Host | In time | Seen | Median | Slowest | Apply max | Process CPU % | Host CPU % | Tick max |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const [label, group] of [...trials].toSorted(([a], [b]) =>
    a.localeCompare(b, 'en', {numeric: true})
  )) {
    const edits = group.flatMap((t) => t.edits);
    const times = edits
      .map((e) => e.latency)
      .filter(
        (value): value is number => value !== null && Number.isFinite(value)
      );
    const cpu = (ms: (trial: ImportTrial) => number | undefined) => {
      const samples = group.map(ms);
      if (!samples.every(Number.isFinite)) return '–';
      const total = samples.reduce<number>((sum, n) => sum + (n ?? 0), 0);
      const window = group.reduce((sum, t) => sum + t.elapsed, 0);
      return rounded((100 * total) / window);
    };
    const cells = [
      label,
      edits.filter((e) => e.inSlot).length + '/' + edits.length,
      times.length,
      rounded(
        times.length
          ? summarize([{latency: times}]).latency.medianMs
          : undefined
      ),
      rounded(Math.max(...times)),
      rounded(Math.max(...edits.map((e) => e.apply))),
      cpu((t) => t.tree?.ms),
      cpu((t) => t.hostMs),
      rounded(Math.max(...group.map((t) => t.longest))),
    ];
    rows.push('| ' + cells.join(' | ') + ' |');
  }
  return rows.join('\n');
}
