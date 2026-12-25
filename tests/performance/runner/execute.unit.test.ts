import {expect, test} from 'vitest';
import {execute, verdict} from './execute.js';
import {assess} from '../reporting/classification.js';
import type {Scenario} from '../types.js';

function fake(
  time: number | ((index: number) => number),
  overrides: Partial<Scenario> = {}
): Scenario {
  return {
    name: 'test',
    product: 'core',
    workload: 'test',
    sample: (index) => ({
      warm: [typeof time === 'function' ? time(index) : time],
    }),
    ...overrides,
  };
}

test('single runs verify results without a relative verdict', async () => {
  const result = await execute(fake(1));
  expect(result.status).toBe('measured');
  expect(result.attempts[0].head.samples).toHaveLength(5);
  expect(result.attempts[0].metrics).toBeUndefined();
});

test('open consumer counts do not give updates the higher startup floor', async () => {
  const editor = (ms: number) =>
    fake(ms, {
      product: 'editor',
      sample: () => ({
        editToProblems: [ms],
        '1-open.editToProblems': [ms],
        '4-open.editToProblems': [ms],
        '4-open.firstProblems': [ms],
      }),
    });
  const result = await execute(editor(12), editor(10), 6);
  expect(result.status).toBe('regression');
  for (const {metrics} of result.attempts) {
    expect(metrics?.editToProblems).toMatchObject({
      status: 'regression',
      minimumMs: 1,
    });
    expect(metrics?.['1-open.editToProblems']).toEqual(metrics?.editToProblems);
    expect(metrics?.['4-open.editToProblems']).toEqual(metrics?.editToProblems);
    expect(metrics?.['4-open.firstProblems']).toMatchObject({
      status: 'stable',
      minimumMs: 5,
    });
  }
});

test('each pair alternates with the same index and separate instrumentation', async () => {
  const log: string[] = [];
  const driver = (name: string) =>
    fake(
      (index) => {
        log.push(name + index);
        return 2;
      },
      {
        observe: () => {
          log.push(name + ' work');
          return {reads: 0};
        },
      }
    );
  const progress: string[] = [];
  const result = await execute(driver('H'), driver('B'), 4, (round, phase) => {
    progress.push(round + ' ' + phase);
  });
  expect(progress).toHaveLength(10);
  expect(progress.slice(0, 4)).toEqual([
    '1 base session 1/4',
    '1 head session 1/4',
    '1 head session 2/4',
    '1 base session 2/4',
  ]);
  expect(progress.slice(-2)).toEqual([
    '1 base observations',
    '1 head observations',
  ]);
  expect(log).toEqual([
    'B0',
    'H0',
    'H1',
    'B1',
    'B2',
    'H2',
    'H3',
    'B3',
    'B work',
    'H work',
  ]);
  expect(result.status).toBe('stable');
  expect(result.attempts[0].base?.observations).toEqual({reads: 0});
});

test('a sustained directional change needs two agreeing series and can be replayed', async () => {
  for (const [value, status] of [
    [5, 'improved'],
    [15, 'regression'],
  ] as const) {
    const result = await execute(fake(value), fake(10));
    expect(result.status).toBe(status);
    expect(result.attempts).toHaveLength(2);
    const replay = verdict(
      result.attempts.map(({base, head}) => ({
        base: base!,
        head,
        metrics: assess('core', base!, head),
      }))
    );
    expect(replay.status).toBe(status);
    expect(result.attempts[0].metrics?.warm.deltaPercent).toBe(
      (value - 10) * 10
    );
  }
});

test('tiny absolute changes stay within tolerance and short or dispersed series give no verdict', async () => {
  expect((await execute(fake(0.06), fake(0.02))).status).toBe('stable');
  expect((await execute(fake(11), fake(10))).status).toBe('stable');
  expect((await execute(fake(2), fake(1), 2)).status).toBe('inconclusive');
  expect((await execute(fake(3), fake(0))).status).toBe('inconclusive');
  const noisy = await execute(
    fake((i) => (i % 2 ? 7 : 22)),
    fake(10)
  );
  expect(noisy.attempts).toHaveLength(2);
  expect(noisy.status).toBe('inconclusive');
  let session = 0;
  const changed = await execute(
    fake(() => (session++ < 6 ? 18 : 10)),
    fake(10)
  );
  expect(changed.status).toBe('inconclusive');
});

test('a repeated tail regression is visible even when the median does not move', async () => {
  function tail(value: number) {
    return fake(0, {
      sample: () => ({warm: [...Array<number>(18).fill(10), value, value]}),
    });
  }
  const result = await execute(tail(35), tail(20));
  expect(result.status).toBe('regression');
  expect(result.attempts[0].metrics?.warm).toMatchObject({
    deltaMs: 0,
    tailPercent: 75,
  });
});

test.each([
  {base: 0, head: -2, failures: ['head checks — invalid reads -2']},
  {base: -2, head: 0, failures: ['base checks — invalid reads -2']},
  {
    base: -2,
    head: -3,
    failures: [
      'base checks — invalid reads -2',
      'head checks — invalid reads -3',
    ],
  },
])(
  'invalid observations preserve both checks and preclude a speedup with $base base and $head head reads',
  async ({base, head, failures}) => {
    const checked: number[] = [];
    const driver = (time: number, reads: number) =>
      fake(time, {
        observe: () => ({reads}),
        verify: (_, work) => {
          checked.push(reads);
          if (reads < 0) {
            throw new Error('invalid reads ' + work.reads);
          }
          return {warm: {medianMs: time, madMs: 0}};
        },
      });

    const result = await execute(driver(1, head), driver(10, base));
    expect(checked).toEqual([base, head]);
    expect(result.status).toBe('failed');
    expect(result.reason.split('\n')).toEqual(failures);
    expect(result.attempts).toHaveLength(1);
    const [attempt] = result.attempts;
    expect(attempt.base?.observations).toEqual({reads: base});
    expect(attempt.head.observations).toEqual({reads: head});
    expect(attempt.metrics).toBeUndefined();
  }
);

test('a missing base observation preserves the independent head evidence', async () => {
  const result = await execute(
    fake(10, {observe: () => ({reads: 1})}),
    fake(10, {observe: () => ({})})
  );
  expect(result.status).toBe('failed');
  expect(result.reason).toContain(
    'base observations — Missing work observations'
  );
  expect(result.attempts[0].head.observations).toEqual({reads: 1});
  expect(result.attempts[0].metrics).toBeUndefined();
});

test('invalid samples, incompatible operations and execution errors cannot pass', async () => {
  for (const candidate of [
    fake(NaN),
    fake(-1),
    fake(1, {sample: () => ({})}),
    fake(1, {sample: () => ({other: [1]})}),
    fake(() => {
      throw new Error('wrong result');
    }),
  ]) {
    expect((await execute(candidate, fake(1))).status).toBe('failed');
  }
  const work = {
    name: 'observe',
    product: 'cli',
    workload: 'RSS',
    observe: () => ({memory: 42}),
  } as const;
  expect((await execute(work, work)).status).toBe('inconclusive');
});

test('a median signal cannot confirm a p95-only signal for the same operation', async () => {
  let trial = 0;
  const driver = (head: boolean) =>
    fake(0, {
      sample() {
        const first = trial++ < 12;
        const median = head && first ? 15 : 10;
        const tail = head && !first ? 40 : 20;
        return {warm: [...Array<number>(18).fill(median), tail, tail]};
      },
    });
  const result = await execute(driver(true), driver(false));
  expect(result.status).toBe('inconclusive');
});

test('sparse p95 evidence does not mask a confirmed median change', async () => {
  const driver = (time: number) =>
    fake(0, {
      sample: () => ({warm: [time, time, time]}),
    });
  expect((await execute(driver(20), driver(10))).status).toBe('regression');
});
