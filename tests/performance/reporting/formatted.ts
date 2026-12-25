import {stripVTControlCharacters} from 'node:util';
import {tailSupport, timingSignals} from './classification.js';
import {median} from '../statistics.js';
import type {ProviderPoint} from '../editor/performance.js';
import type {Attempt} from '../runner/execute.js';
import type {Series} from '../types.js';
import type {Report} from './report.js';

function decimal(value?: number | null, signed = false, digits = 3) {
  if (value == null) return '—';
  const rounded = Number(
    value.toFixed(digits === 3 && Math.abs(value) < 0.1 ? 4 : digits)
  );
  return (signed && rounded > 0 ? '+' : '') + rounded;
}

function change(value: number | null | undefined) {
  return decimal(value, true);
}

function percent(value: number | null | undefined) {
  return value == null ? '—' : decimal(value, true, 1) + '%';
}

function clean(value: string) {
  return stripVTControlCharacters(value).replace(/\s+/g, ' ').trim();
}

function escape(value: string) {
  return clean(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('|', '\\|');
}

function table(headers: string[], rows: string[][], markdown: boolean) {
  if (markdown) {
    return [headers, headers.map((_, i) => (i === 0 ? '---' : '---:')), ...rows]
      .map((row) => '| ' + row.map(escape).join(' | ') + ' |')
      .join('\n');
  }
  const lines = [headers, ...rows].map((row) => row.map(clean));
  const widths = headers.map((_, i) =>
    Math.max(...lines.map((row) => row[i].length))
  );
  return lines
    .map((row) =>
      row
        .map((cell, i) =>
          i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i])
        )
        .join('  ')
        .trimEnd()
    )
    .join('\n');
}

export function describeTail(
  base: Series,
  head: Series,
  name: string,
  direction: number
) {
  if (!direction) {
    return '—';
  }
  const {repeats, agreeing, pairs} = tailSupport(base, head, name, direction);
  return agreeing === null
    ? repeats + '/session (short)'
    : agreeing + '/' + pairs;
}

function timing({base, head, metrics}: Attempt, markdown: boolean) {
  const values = Object.entries(head.summary);
  if (!values.length) return [];
  if (!base)
    return [
      table(
        ['Operation', 'n', 'Median ms', 'MAD ms', 'p95 ms'],
        values.map(([name, stats]) => [
          name,
          String(head.samples.reduce((sum, row) => sum + row[name].length, 0)),
          decimal(stats.medianMs),
          decimal(stats.madMs),
          decimal(stats.p95Ms),
        ]),
        markdown
      ),
    ];
  const medians: string[][] = [];
  const tails: string[][] = [];
  for (const [name, stats] of values) {
    const before = base.summary[name];
    const delta = metrics?.[name];
    const signals = delta && timingSignals(delta);
    let signal = delta?.status ?? '—';
    if (
      signals?.tail &&
      !signals.center &&
      (signal === 'regression' || signal === 'improved')
    ) {
      signal = signals.tail > 0 ? 'p95 increase' : 'p95 decrease';
    }
    medians.push([
      name,
      decimal(before?.medianMs),
      decimal(stats.medianMs),
      change(delta?.deltaMs),
      percent(delta?.deltaPercent),
      decimal(before?.madMs),
      decimal(stats.madMs),
      signal,
    ]);
    if (before?.p95Ms != null || stats.p95Ms != null)
      tails.push([
        name,
        decimal(before?.p95Ms),
        decimal(stats.p95Ms),
        change(delta?.tailMs),
        percent(delta?.tailPercent),
        describeTail(base, head, name, signals?.tail ?? 0),
      ]);
  }
  return [
    table(
      [
        'Operation',
        'Base median',
        'Head median',
        'Paired Δ ms',
        'Paired Δ %',
        'Base MAD',
        'Head MAD',
        'Signal',
      ],
      medians,
      markdown
    ),
    ...(tails.length
      ? [
          table(
            ['Operation', 'Base p95', 'Head p95', 'Δ ms', 'Δ %', 'p95 support'],
            tails,
            markdown
          ),
        ]
      : []),
  ];
}

function mib(value: unknown) {
  return typeof value === 'number'
    ? decimal(value / 1024 / 1024, false, 1)
    : '—';
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function providerRows(series: Series, side: string) {
  const rows: string[][] = [];
  function collect(name: string, data: Record<string, unknown>) {
    if (!Array.isArray(data.providers)) return;
    const groups = Map.groupBy(
      data.providers as ProviderPoint[],
      (point) => point.operation
    );
    for (const [operation, points] of groups) {
      const duration = (key: 'waitingMs' | 'executionMs') =>
        points.every((point) => Number.isFinite(point[key]))
          ? decimal(median(points.map((point) => point[key])))
          : '—';
      rows.push([
        name + operation,
        side,
        String(points.length),
        duration('waitingMs'),
        duration('executionMs'),
      ]);
    }
  }
  collect('', series.observations);
  for (const [name, value] of Object.entries(series.observations))
    if (record(value)) collect(name + '.', value);
  return rows;
}

// Summarize known counters once per operation. The original observation tree
// (including every editor checkpoint) is preserved in the saved document.
function counters(series: Series, side: string) {
  const rows: string[][] = [];
  function collect(key: string, item: Record<string, unknown>) {
    const client = record(item.client) ? item.client : item;
    const memory = record(item.memory) ? item.memory : item;
    const host = record(item.sharedExtensionHost)
      ? Object.values(item.sharedExtensionHost)
          .filter(record)
          .map((sample) => sample.rss)
          .filter((rss): rss is number => typeof rss === 'number')
      : [];
    const peak = host.length ? Math.max(...host) : memory.hostPeakRssBytes;
    if (
      client.requestCount != null ||
      peak != null ||
      memory.sampledNativeRssBytes != null
    )
      rows.push([
        key || 'session',
        side,
        String(client.requestCount ?? '—'),
        String(client.sourceFilesFetched ?? '—'),
        mib(peak),
        mib(memory.sampledNativeRssBytes),
      ]);

    // One session may report its own memory and separate first/warm clients.
    // Skip the fields consumed above and keep the workload and phase names.
    for (const [name, nested] of Object.entries(item)) {
      if (
        !record(nested) ||
        ['client', 'memory', 'sharedExtensionHost'].includes(name)
      )
        continue;
      collect(name === 'work' ? key : key ? key + '.' + name : name, nested);
    }
  }
  collect('', series.observations);
  return rows;
}

export function formatted(report: Report, markdown: boolean, verbose: boolean) {
  const lines: string[] = [];
  const safe = markdown ? escape : clean;
  const title = (value: string, level = 2) => {
    const prefix = markdown
      ? '#'.repeat(level) + ' '
      : lines.length
        ? '\n'
        : '';
    lines.push(prefix + safe(value));
  };
  title('Performance report', 1);
  if (report.schemaVersion === 1)
    lines.push(
      'Schema 1 · provider attribution and paired resource evidence unavailable.'
    );
  lines.push(safe(report.command.join(' ')));
  const env = report.environment;
  if (env)
    lines.push(
      safe(
        [
          env.cpu,
          env.platform + ' ' + env.arch,
          'Node ' + env.node,
          'TS ' + env.typescript,
          'Runner ' +
            env.revision.slice(0, 12) +
            (env.dirty ? ' (modified)' : ''),
        ].join(' · ')
      )
    );
  const ids: string[] = [];
  for (const [key, item] of Object.entries(report.inputs ?? {})) {
    if (record(item) && typeof item.id === 'string')
      ids.push(key + ' ' + (item.kind ?? '') + ' ' + item.id.slice(0, 12));
  }
  if (ids.length) lines.push(safe(ids.join(' · ')));
  if (report.error) lines.push(safe('Failed — ' + report.error));
  const entries = Object.entries(report.results).filter(
    ([, result]) => result.status !== 'skipped'
  );
  const choices = new Map<string, string[]>();
  for (const item of report.selection) {
    const key = (item.selected ? 'Run' : 'Skip') + ' — ' + item.reason;
    const names = choices.get(key) ?? [];
    names.push(item.name);
    choices.set(key, names);
  }
  if (report.command.includes('--list') && report.selection.length) {
    lines.push(
      table(
        ['Scenario', 'Workload', 'Selection'],
        report.selection.map((item) => [
          item.name,
          item.workload,
          (item.selected ? 'Run' : 'Skip') + ' — ' + item.reason,
        ]),
        markdown
      )
    );
  } else {
    for (const [why, names] of choices) {
      const summary =
        names.length > 5 && !verbose
          ? names.length + ' scenarios'
          : names.join(', ');
      lines.push(safe(why + ' · ' + summary));
    }
  }
  if (entries.some(([, result]) => result.attempts.some((a) => a.base))) {
    lines.push(
      'Times in ms. Median deltas use paired differences. p95 deltas compare pooled percentiles. Signals apply to one series. For flagged p95 changes, support counts pairs in the pooled direction. Tail confirmation needs at least 20 observations per session and 75% agreement in each series.'
    );
  }
  for (const [name, result] of entries) {
    title(name + ' · ' + result.status);
    if (result.attempts.some((item) => item.head.resources)) {
      const workload = report.selection.find(
        (item) => item.name === name
      )?.workload;
      if (workload) lines.push(safe(workload));
    }
    lines.push(safe(result.reason));
    for (const [index, attempt] of result.attempts.entries()) {
      const {head, base} = attempt;
      const count = base
        ? base.samples.length + ' base / ' + head.samples.length + ' head'
        : head.samples.length;
      const detail = [
        result.attempts.length > 1 ? 'Series ' + (index + 1) : '',
        head.samples.length || base?.samples.length ? count + ' sessions' : '',
      ];
      if (head.observations.vscode)
        detail.push(
          'VS Code ' +
            head.observations.vscode +
            ' · Native Preview ' +
            head.observations.nativePreview
        );
      if (detail.some(Boolean))
        lines.push(safe(detail.filter(Boolean).join(' · ')));
      lines.push(...timing(attempt, markdown));
      const providers = [
        ...(base ? providerRows(base, 'base') : []),
        ...providerRows(head, 'head'),
      ];
      if (providers.length)
        lines.push(
          table(
            ['Provider', 'Side', 'n', 'Median wait ms', 'Median execution ms'],
            providers,
            markdown
          )
        );
      if (attempt.resources) {
        lines.push(
          table(
            [
              'Resource · MiB',
              'Pairs',
              'Base',
              'MAD',
              'Head',
              'MAD',
              'Paired Δ',
              'Δ %',
              'Signal',
            ],
            Object.entries(attempt.resources).map(([key, item]) => [
              key,
              String(item.pairs),
              mib(item.base.median),
              mib(item.base.mad),
              mib(item.head.median),
              mib(item.head.mad),
              change(item.deltaBytes / 1024 / 1024),
              percent(item.deltaPercent),
              item.status,
            ]),
            markdown
          )
        );
      } else {
        for (const [side, series] of Object.entries({base, head})) {
          for (const trial of series?.resources ?? []) {
            const memoryRows: string[][] = [];
            for (const [key, observation] of Object.entries(trial)) {
              if (!record(observation) || !record(observation.samples))
                continue;
              for (const [label, point] of Object.entries(
                observation.samples
              )) {
                if (record(point))
                  memoryRows.push([
                    key + '.' + label,
                    side,
                    mib(point.heapUsed),
                    mib(point.rss),
                    mib(point.nativeRss),
                  ]);
              }
              memoryRows.push([
                key + '.peak',
                side,
                '—',
                mib(observation.hostPeakRssBytes),
                mib(observation.sampledNativeRssBytes),
              ]);
            }
            if (memoryRows.length)
              lines.push(
                table(
                  [
                    'Checkpoint · MiB',
                    'Side',
                    'Driver heap',
                    'Driver RSS',
                    'Native RSS',
                  ],
                  memoryRows,
                  markdown
                )
              );
          }
        }
      }
      for (const [side, series] of Object.entries({base, head})) {
        if (series?.growth?.length)
          lines.push(
            table(
              ['Scale', 'Side', 'Input', 'Median ratio', 'Δ ms'],
              series.growth.map((size) => [
                size.small + ' → ' + size.large,
                side,
                size.factor + '×',
                size.ratio === null ? '—' : decimal(size.ratio) + '×',
                change(size.deltaMs),
              ]),
              markdown
            )
          );
      }
      if (attempt.workDeltas) {
        const entries = Object.entries(attempt.workDeltas);
        const changes = entries.filter(([, row]) => verbose || row.delta !== 0);
        lines.push(
          'Work counters · one observation per side · ' +
            (entries.length - changes.length) +
            ' unchanged rows omitted.'
        );
        if (changes.length)
          lines.push(
            table(
              ['Counter', 'Base', 'Head', 'Δ'],
              changes.map(([key, row]) => [
                key,
                decimal(row.base),
                decimal(row.head),
                change(row.delta),
              ]),
              markdown
            )
          );
      }
      const rows = [
        ...(base ? counters(base, 'base') : []),
        ...counters(head, 'head'),
      ];
      if (rows.length)
        lines.push(
          table(
            [
              'Observation',
              'Side',
              'RPCs',
              'Source transfers',
              'Host MiB',
              'Native MiB',
            ],
            rows,
            markdown
          )
        );
    }
  }
  if (verbose) {
    title('Recorded evidence');
    const json = JSON.stringify(report, null, 2);
    // Indented Markdown code blocks also tolerate embedded fences.
    lines.push(
      markdown
        ? json
            .split('\n')
            .map((line) => '    ' + line)
            .join('\n')
        : json
    );
  }
  return lines.join(markdown ? '\n\n' : '\n');
}
