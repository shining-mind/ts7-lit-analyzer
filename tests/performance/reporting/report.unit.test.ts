import {expect, test} from 'vitest';
import {execute} from '../runner/execute.js';
import type {Scenario} from '../types.js';
import {readReport} from './replay.js';
import {exitCode, outputFormat, render, type Report} from './report.js';

function fake(values: number[], tail = 15): Scenario {
  return {
    name: 'probe',
    product: 'core',
    workload: 'test',
    sample: (index) => ({
      warm: [
        ...Array<number>(18).fill(values[index % values.length]),
        tail,
        tail,
      ],
      cold: [0],
    }),
    observe: () => ({
      client: {requestCount: 3, sourceFilesFetched: 2},
      work: {checkpoint: 'detailed evidence'},
    }),
  };
}

async function example(): Promise<Report> {
  return {
    schemaVersion: 1,
    command: ['pnpm', 'perf:compare', 'probe'],
    selection: [],
    results: {
      probe: await execute(fake([10, 12, 10, 12], 30), fake([9, 11, 11, 9]), 4),
    },
  };
}

test('paired work differences preserve equal, changed and unavailable counters for review', async () => {
  const report = await example();
  const driver = (frameworkScans: number, extra: Record<string, number>) => ({
    ...fake([10]),
    sample: () => ({warm: [10]}),
    observe: () => ({
      work: {bindingDeletion: {frameworkScans, localUpdates: 2, ...extra}},
    }),
  });
  const result = await execute(
    driver(1, {reads: 4, parses: 5}),
    driver(2, {reads: 0})
  );
  report.results.probe = result;
  expect(result.status).toBe('stable');
  const replay = readReport(render(report, 'json'));
  expect(replay.results.probe.attempts[0].workDeltas).toEqual({
    'work.bindingDeletion.frameworkScans': {base: 2, head: 1, delta: -1},
    'work.bindingDeletion.localUpdates': {base: 2, head: 2, delta: 0},
    'work.bindingDeletion.reads': {base: 0, head: 4, delta: 4},
    'work.bindingDeletion.parses': {base: null, head: 5, delta: null},
  });
  expect(render(replay, 'markdown')).toContain(
    '| work.bindingDeletion.frameworkScans | 2 | 1 | -1 |'
  );
  expect(render(replay, 'terminal').replace(/\s+/g, ' ')).toContain(
    'work.bindingDeletion.reads 0 4 +4'
  );
  expect(render(replay, 'markdown', true)).toContain(
    '| work.bindingDeletion.localUpdates | 2 | 2 | 0 |'
  );
});

test('pipes default to JSON and interactive terminals have an explicit override', () => {
  expect(outputFormat(undefined, false, false)).toBe('json');
  expect(outputFormat(undefined, false, true)).toBe('terminal');
  expect(outputFormat(undefined, true, true)).toBe('json');
  expect(outputFormat('markdown', false, true)).toBe('markdown');
  expect(() => outputFormat('csv', false)).toThrow('--format');
  expect(() => outputFormat('terminal', true)).toThrow('--json');
});

test('batch tables keep both phases and separate process memory without duplicate client rows', async () => {
  const report = await example();
  const attempt = report.results.probe.attempts[0];
  const client = {requestCount: 123, sourceFilesFetched: 456};
  attempt.head.observations = {
    '1-files': {work: {client, hostPeakRssBytes: 19 * 1024 ** 2}},
    '16-files': {
      work: {
        first: {client},
        warm: {client: {requestCount: 8, sourceFilesFetched: 0}},
      },
      memory: {hostPeakRssBytes: 33 * 1024 ** 2},
    },
  };
  const markdown = render(report, 'markdown');
  const terminal = render(report, 'terminal');
  for (const cells of [
    ['1-files', 'head', '123', '456', '19', '—'],
    ['16-files.first', 'head', '123', '456', '—', '—'],
    ['16-files.warm', 'head', '8', '0', '—', '—'],
    ['16-files', 'head', '—', '—', '33', '—'],
  ]) {
    expect(markdown).toContain('| ' + cells.join(' | ') + ' |');
    expect(terminal.replace(/\s+/g, ' ')).toContain(cells.join(' '));
  }
  expect(markdown.match(/123 \| 456/g)).toHaveLength(2);
});

test('a saved document replays both tables without resampling or inventing a missing tail', async () => {
  const report = await example();
  const encoded = render(report, 'json');
  const replay = readReport(encoded);
  expect(replay).toEqual(report);
  const a = report.results.probe.attempts[0];
  expect(a.metrics?.warm).toMatchObject({
    tailMs: 15,
    tailPercent: 100,
    deltaMs: 1,
  });
  expect(a.metrics?.cold).toMatchObject({
    tailMs: null,
    tailPercent: null,
    deltaPercent: null,
  });
  const md = render(replay, 'markdown');
  expect(md).toContain('| Base median | Head median | Paired Δ ms |');
  expect(md).toContain('| Base p95 | Head p95 | Δ ms | Δ % |');
  expect(md).toContain('p95 increase');
  expect(md).toContain('| warm | 15 | 30 | +15 | +100% | 4/4 |');
  expect(md).toContain('| cold | 0 | 0 | 0 | — |');
  expect(md).toContain('Series 2');
  expect(md).not.toContain('detailed evidence');
  expect(render(replay, 'markdown', true)).toContain('detailed evidence');
  expect(render(replay, 'terminal')).toContain('p95 support');
  expect(render(replay, 'json')).toBe(encoded);
});

test('paired change uses the median of the differences and not a difference of medians', async () => {
  const report = await example();
  report.results.probe = await execute(
    fake([4, 8, 2, 10]),
    fake([3, 5, 7, 9]),
    4
  );
  expect(render(report, 'markdown')).toContain('| warm | 6 | 6 | +1 |');
});

test('single reports display samples, counter-only observations and failures without a comparison', async () => {
  const report = await example();
  report.results.probe = await execute(fake([4]));
  report.results.memory = await execute({
    name: 'memory',
    product: 'core',
    workload: 'memory',
    observe: () => ({app: {hostPeakRssBytes: 1048576}}),
  });
  const md = render(report, 'markdown');
  expect(md).toContain('| warm | 100 | 4 | 0 | 15 |');
  expect(md).toContain('| app | head | — | — | 1 | — |');
  expect(md).not.toContain('Paired');
  expect(exitCode(report)).toBe(0);
  report.results.failed = {
    status: 'failed',
    reason: 'bad | check\n<value>',
    attempts: [],
  };
  expect(render(report, 'markdown')).toContain('bad \\| check &lt;value&gt;');
  expect(exitCode(readReport(render(report, 'json')))).toBe(1);
});

test('replay rejects malformed or unsupported evidence', () => {
  expect(() => readReport('not json')).toThrow();
  expect(() => readReport('{"schemaVersion":3}')).toThrow('schemaVersion');
  expect(() =>
    readReport(
      '{"schemaVersion":1,"command":[],"results":{"bad":{}},"selection":[]}'
    )
  ).toThrow('Invalid');
});
