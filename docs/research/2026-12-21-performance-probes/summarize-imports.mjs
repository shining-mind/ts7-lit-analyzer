import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

import {summarize} from '../../../tests/performance/statistics.mjs';

const rounded = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');

/** Preserve every slot. A missed marker is not a zero-latency result. */
export function summarizeImports(inputs) {
  const trials = new Map();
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
    const times = edits.map((e) => e.latency).filter(Number.isFinite);
    const cpu = (ms) => {
      const samples = group.map(ms);
      if (!samples.every(Number.isFinite)) return '–';
      const total = samples.reduce((sum, n) => sum + n, 0);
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

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const files = process.argv.slice(2);
  assert.ok(files.length, 'Pass paths to the saved interval results');
  const inputs = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(file, 'utf8')))
  );
  console.log(summarizeImports(inputs));
}
