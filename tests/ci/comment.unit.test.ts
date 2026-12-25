import {expect, test} from 'vitest';
import {execute} from '../performance/runner/execute.js';
import type {Scenario} from '../performance/types.js';
import {pairs, verifyResult} from './assessment.js';
import {renderComment} from './comment.js';
import type {Comparison} from './performance.js';

const source = {
  repository: 'example/repo',
  pr: '7',
  base: 'a'.repeat(40),
  head: 'b'.repeat(40),
  run: '9',
  attempt: '2',
};
const driver = (slow = 0, fast = 0.01, votes = 6): Scenario => ({
  name: 'typing',
  product: 'editor',
  workload: 'test',
  sample: (index) => ({
    unchanged: [10],
    first: [10 + slow],
    micro: [index < votes ? fast : 0.01],
    tail: [10, 10, 10 + slow],
  }),
});
async function compare(
  head: Scenario,
  base = driver(),
  single = true
): Promise<Comparison> {
  const result = await execute(head, base, pairs, undefined, single);
  return {
    name: head.name,
    product: head.product,
    status: verifyResult(head, result, single),
    attempts: result.attempts,
  };
}

test('the legend explains all columns and counts scenarios even without deviations', async () => {
  const text = renderComment(source, [await compare(driver())]);
  expect(text).toContain('| VS Code | 1 | — | — | — |');
  expect(text).toContain('<summary>Legend</summary>');
  for (const name of [
    'Category',
    'Stable',
    'Improved',
    'Regressed',
    'Inconclusive',
  ])
    expect(text).toContain('**' + name + '**');
  expect(text).toContain('Each cell counts scenarios');
  expect(text).not.toContain('| Operation |');
  expect(text).toContain('runs/9/attempts/2');
  expect(text).toContain('runs/9#artifacts');
});

test('one collapsed section shows only deviations, pooled tails and fast operations', async () => {
  const item = await compare(driver(5, 0.015, 5));
  const text = renderComment(source, [item]);
  expect(text.match(/<details>/g)).toHaveLength(1);
  const tables = text.split('\n\n').filter((block) => block.startsWith('|'));
  expect(tables).toHaveLength(3);
  for (const table of tables) {
    const [header, ...rows] = table
      .split('\n')
      .map((row) => row.slice(1, -1).split('|'));

    for (const row of rows) {
      expect(row).toHaveLength(header.length);
    }
  }

  expect(text).toContain('| VS Code | — | — | — | 1 |');
  expect(text).toContain(
    '| `tail` | 10 → 10 ms | 0.0% | 10 → 15 ms | **+50.0%** | 3/session (short) |'
  );
  expect(text).toContain('| `first` | 10 → 15 ms | **+50.0%** | — | — |');
  expect(text).toContain('| `micro` | 10 → 15 µs | +5 µs (+50.0%) | 5/6 |');
  expect(text).not.toContain('unchanged');
  const metrics = item.attempts[0].metrics!;
  metrics['x|@someone'] = metrics.first;
  expect(() => renderComment(source, [item])).toThrow();
});

test('a large pooled p95 stays visible when too few pairs agree', async () => {
  const scenario = (votes: number): Scenario => ({
    ...driver(),
    sample: (i) => {
      const tail = i < votes ? 40 : 20;
      return {warm: [...Array<number>(18).fill(10), tail, tail]};
    },
  });
  const text = renderComment(source, [await compare(scenario(4), scenario(0))]);
  expect(text).toContain('| VS Code | — | — | — | 1 |');
  expect(text).toContain('20 → 40 ms | **+100.0%** | 4/6 |');
  expect(text).toContain('75% agreement');
});

test('the paired percentage is independent of the two session medians', async () => {
  const varying = (samples: number[]): Scenario => ({
    ...driver(),
    sample: (i) => ({warm: [samples[i]]}),
  });
  const item = await compare(
    varying([20, 20, 20, 20, 50, 50]),
    varying([10, 10, 10, 30, 30, 30])
  );
  const text = renderComment(source, [item]);
  expect(text).toContain('20 → 20 ms | **+83.3%**');
});

test.each([
  [0.0131, 5, true],
  [0.0129, 6, false],
  [0.014, 4, false],
  [0.005, 6, false],
] as const)(
  'fast median %s with %s candidate sessions keeps its stable verdict',
  async (value, votes, flag) => {
    const text = renderComment(source, [
      await compare(driver(0, value, votes)),
    ]);
    expect(text.includes('Fast operations')).toBe(flag);
    expect(text).toContain('| VS Code | 1 | — | — | — |');
  }
);
test('confirmed memory and timing results count once across both series', async () => {
  const memory = (bytes: number): Scenario => ({
    product: 'core',
    name: 'memory',
    workload: 'test',
    resources: {
      collect: () => ({bytes}),
      metrics: (data) => ({rss: Number(data.bytes)}),
    },
  });
  const text = renderComment(source, [
    await compare(memory(140e6), memory(100e6), false),
    await compare(driver(-6), driver(), false),
  ]);
  expect(text).toContain('| Memory | — | — | 1 | — |');
  expect(text).toContain('| VS Code | — | 1 | — | — |');
  expect(text).toContain(
    '| memory (2) | `rss` | 95.37 → 133.5 MiB | **+40.0%** | — | — |'
  );
  expect(text).not.toContain('Single series');
});
