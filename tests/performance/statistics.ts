import assert from 'node:assert/strict';

export type Sample = Record<string, number[]>;
export type Summary = Record<
  string,
  {medianMs: number; madMs: number; p95Ms?: number}
>;
export type Counters = Record<string, Record<string, number | null>>;

export function median(values: readonly number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Independent observations can include signed deltas, e.g. after garbage collection. */
export function medianAndMad(values: readonly number[]) {
  assert.ok(values.length > 0 && values.every(Number.isFinite));
  const center = median(values);
  return {
    median: center,
    mad: median(values.map((value) => Math.abs(value - center))),
  };
}

export function p95(values: readonly number[]) {
  return values.toSorted((a, b) => a - b)[Math.ceil(0.95 * values.length) - 1];
}

export function summarize(samples: readonly Sample[]): Summary {
  assert.ok(
    samples.length && Object.keys(samples[0]).length,
    'Missing measurements'
  );
  const summary: Summary = {};
  const operations = Object.keys(samples[0]);
  for (const sample of samples)
    assert.deepEqual(Object.keys(sample), operations);

  for (const operation of operations) {
    const groups = samples.map((sample) => sample[operation]);
    const size = groups[0].length;
    assert.ok(
      size > 0 &&
        groups.every(
          (group) =>
            group.length === size &&
            group.every((time) => Number.isFinite(time) && time >= 0)
        )
    );
    const {median: medianMs, mad: madMs} = medianAndMad(groups.map(median));
    summary[operation] = {medianMs, madMs};

    if (size > 1) {
      summary[operation].p95Ms = p95(groups.flat());
    }
  }

  return summary;
}

/** One vote per pair, even for operations with many warm samples. */
export function pairedDeltas(base: readonly Sample[], head: readonly Sample[]) {
  assert.ok(base.length > 0 && base.length === head.length);
  const changes: Record<string, {ms: number[]; percent: number[]}> = {};
  for (const [index, before] of base.entries()) {
    const after = head[index];
    assert.deepEqual(Object.keys(before), Object.keys(after));

    for (const [operation, times] of Object.entries(before)) {
      assert.equal(times.length, after[operation].length);
      const a = median(times);
      const b = median(after[operation]);
      const {ms, percent} = (changes[operation] ??= {
        ms: [] as number[],
        percent: [] as number[],
      });
      ms.push(b - a);
      if (a > 0) {
        percent.push(((b - a) / a) * 100);
      }
    }
  }

  return Object.fromEntries(
    Object.entries(changes).map(([name, {ms, percent}]) => [
      name,
      {
        deltaMs: median(ms),
        deltaPercent: percent.length === ms.length ? median(percent) : null,
      },
    ])
  );
}
