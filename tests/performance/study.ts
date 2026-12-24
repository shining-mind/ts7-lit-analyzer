import {
  pairedDeltas,
  summarize,
  type Sample,
  type Counters,
} from './statistics.js';
import {checkPairs, order as pairOrder} from './runner/schedule.js';

import type {Side} from './types.js';
type Run = (side: Side, counters: boolean, index: number) => Sample | Counters;
function isSample(value: Sample | Counters): value is Sample {
  return Object.values(value).every(Array.isArray);
}

export function compare(scenario: string, pairs: number, run: Run) {
  checkPairs(pairs);
  const samples: Record<Side, Sample[]> = {base: [], head: []};
  for (let index = 0; index < pairs; index++) {
    const order = pairOrder(index);
    for (const side of order) {
      const sample = run(side, false, index);
      if (!isSample(sample)) throw new Error('Expected trial samples');
      samples[side].push(sample);
    }
  }

  const summary = {
    base: summarize(samples.base),
    head: summarize(samples.head),
  };
  const changes = pairedDeltas(samples.base, samples.head);
  const counters: Partial<Record<Side, Counters>> = {};
  if (scenario !== 'parser') {
    for (const side of ['base', 'head'] as const) {
      const values = run(side, true, 0);
      if (Object.values(values).some(Array.isArray))
        throw new Error('Expected trial counters');
      counters[side] = values as Counters;
    }
  }

  return {summary, changes, counters, samples};
}

export function print({
  summary,
  changes,
  counters,
}: ReturnType<typeof compare>) {
  const round = (n: number | null | undefined) =>
    n == null ? null : +n.toFixed(4);
  console.table(
    Object.entries(changes).map(([operation, change]) => {
      const a = summary.base[operation];
      const b = summary.head[operation];
      return {
        operation,
        baseMs: round(a.medianMs),
        headMs: round(b.medianMs),
        pairedMs: round(change.deltaMs),
        'paired%': round(change.deltaPercent),
        baseMAD: round(a.madMs),
        headMAD: round(b.madMs),
        baseP95: round(a.p95Ms),
        headP95: round(b.p95Ms),
      };
    })
  );

  const head = counters.head;
  if (counters.base && head) {
    console.table(
      Object.entries(counters.base).map(([operation, before]) => {
        const after = head[operation];
        return {
          operation,
          ...Object.fromEntries(
            Object.keys(before).map((key) => [
              key,
              `${before[key]} → ${after[key]}`,
            ])
          ),
        };
      })
    );
  }
}
