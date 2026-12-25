import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
import {timingSignals} from '../performance/reporting/classification.js';
import {memorySignal} from '../performance/reporting/resources.js';
import {median} from '../performance/statistics.js';
import type {Attempt} from '../performance/runner/execute.js';
import {pairs} from './assessment.js';
import {assessGroups, comparisonPlans, type Comparison} from './performance.js';

type Source = Parameters<typeof comparisonPlans>[0] & {repository: string};

function percentage(value: number | null, highlight: number | boolean) {
  if (value === null) return '—';
  assert.ok(Number.isFinite(value));
  const formatted = (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  return highlight ? '**' + formatted + '**' : formatted;
}

function category(item: Comparison) {
  if (item.attempts[0].resources) return 'Memory';
  return {core: 'Core', cli: 'CLI', editor: 'VS Code'}[item.product];
}

function counts(label: string, items: Comparison[]) {
  const values = ['stable', 'improved', 'regression', 'inconclusive'].map(
    (status) => items.filter((item) => item.status === status).length || '—'
  );
  return '| ' + [label, ...values].join(' | ') + ' |';
}

function timeChange(ms: number) {
  if (ms >= 1) return '+' + ms.toFixed(2) + ' ms';
  return '+' + Number((ms * 1000).toPrecision(2)) + ' µs';
}

function deviations(
  name: string,
  round: Attempt,
  rows: string[],
  fast: string[]
) {
  // Never interpolate artifact Markdown, messages, or arbitrary labels.
  function row(operation: string, change: string, last: string) {
    assert.match(operation, /^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,119}$/);
    return (
      '| ' + [name, '`' + operation + '`', change, last].join(' | ') + ' |'
    );
  }
  for (const [key, metric] of Object.entries(round.metrics ?? {})) {
    if (metric.status !== 'stable') {
      const {center, tail} = timingSignals(metric);
      rows.push(
        row(
          key,
          percentage(metric.deltaPercent, center),
          percentage(metric.tailPercent, tail)
        )
      );
      continue;
    }
    const {deltaPercent, deltaMs, minimumMs} = metric;
    if (
      deltaPercent === null ||
      deltaPercent < 30 ||
      deltaMs <= 0 ||
      deltaMs >= minimumMs
    )
      continue;
    assert.ok(round.base);
    const before = round.base.samples;
    const slower = round.head.samples.filter(
      (sample, i) => median(sample[key]) > median(before[i][key])
    ).length;
    if (slower >= 5) {
      fast.push(
        row(
          key,
          timeChange(deltaMs) + ' (' + percentage(deltaPercent, false) + ')',
          slower + '/' + pairs
        )
      );
    }
  }
  for (const [key, metric] of Object.entries(round.resources ?? {})) {
    if (metric.status === 'stable') continue;
    const signal = memorySignal(
      metric.deltaBytes,
      metric.deltaPercent,
      metric.minimumBytes
    );
    rows.push(row(key, percentage(metric.deltaPercent, signal), '—'));
  }
}

export function renderComment(source: Source, items: Comparison[]) {
  const {repository, run, attempt, base, head} = source;
  assert.match(repository, /^[\w.-]+\/[\w.-]+$/);
  for (const id of [run, attempt]) assert.match(id, /^[1-9]\d*$/);
  for (const sha of [base, head]) assert.match(sha, /^[a-f0-9]{40}$/);
  assert.ok(items.length);
  const url = 'https://github.com/' + repository + '/actions/runs/' + run;
  const lines = [
    '### Performance comparison',
    '',
    '`' +
      base.slice(0, 7) +
      '` → `' +
      head.slice(0, 7) +
      '` · ' +
      items.length +
      ' scenarios · ' +
      pairs +
      ' pairs',
    '',
    '| Category | Stable | Improved | Regressed | Inconclusive |',
    '| --- | ---: | ---: | ---: | ---: |',
  ];
  const rows: string[] = [];
  const fast: string[] = [];
  for (const label of ['Core', 'CLI', 'VS Code', 'Memory']) {
    const group = items.filter((item) => category(item) === label);
    if (!group.length) continue;
    lines.push(counts(label, group));
    for (const {name, attempts} of group) {
      assert.match(name, /^[a-z][a-z0-9-]*$/);
      for (const [index, round] of attempts.entries()) {
        const series = attempts.length === 1 ? '' : ' (' + (index + 1) + ')';
        deviations(name + series, round, rows, fast);
      }
    }
  }
  lines.push(counts('**Total**', items), '');
  const repeated = items.some((item) => item.attempts.length > 1);
  const labels = [];
  if (rows.length)
    labels.push(
      rows.length +
        (repeated
          ? ' series rows'
          : rows.length === 1
            ? ' operation'
            : ' operations')
    );
  if (fast.length)
    labels.push(
      fast.length + (fast.length === 1 ? ' fast operation' : ' fast operations')
    );
  lines.push(
    '<details>',
    '<summary>' +
      (labels.length
        ? 'Legend and deviations (' + labels.join(' and ') + ')'
        : 'Legend') +
      '</summary>',
    '',
    'Each cell counts scenarios. A dash in the summary means zero. One scenario can contain several operations.',
    '',
    '- **Category** groups scenarios by product or memory usage. Each scenario counts once.',
    '- **Stable** means changes stayed within the noise filters.',
    '- **Improved** means a second series confirmed faster execution or lower memory usage.',
    '- **Regressed** means a second series confirmed slower execution or higher memory usage.',
    '- **Inconclusive** means the data was too variable, insufficient, conflicting or awaiting confirmation.',
    ''
  );
  if (rows.length)
    lines.push(
      '**Operation deviations**',
      '',
      'Bold changes cross both noise filters. Positive values mean slower execution or higher memory use. A dash here means unavailable.',
      '',
      '| Scenario | Operation | Δ median | Δ p95 |',
      '| --- | --- | ---: | ---: |',
      ...rows.slice(0, 120),
      ''
    );
  if (fast.length)
    lines.push(
      '**Fast operations with large relative changes**',
      '',
      '| Scenario | Operation | Paired Δ | Slower pairs |',
      '| --- | --- | ---: | ---: |',
      ...fast.slice(0, 30),
      '',
      'Below the timing noise filter. Informational only.',
      ''
    );
  if (rows.length > 120 || fast.length > 30)
    lines.push('Additional rows omitted. See the full report.', '');
  lines.push('</details>', '');
  if (!repeated)
    lines.push('Single series. Performance signals require human review.', '');
  lines.push(
    '[Full report](' +
      url +
      '/attempts/' +
      attempt +
      ') · [Artifacts](' +
      url +
      '#artifacts)'
  );
  const body = lines.join('\n');
  assert.ok(Buffer.byteLength(body) < 50000);
  return body;
}

if (import.meta.main) {
  const source = JSON.parse(process.env.COMPARISON_SOURCE!) as Source;
  const {pr, run, attempt, base, head} = source;
  const plans = comparisonPlans(
    {pr, run, attempt, base, head},
    process.env.PERFORMANCE_REVIEW !== 'required'
  );
  const {comparisons} = assessGroups(process.argv[2], plans);
  const body = renderComment(source, comparisons);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      'body=' + Buffer.from(body).toString('base64') + '\n'
    );
  } else console.log(body);
}
