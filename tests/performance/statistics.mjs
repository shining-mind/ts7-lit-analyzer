import assert from 'node:assert/strict';

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarize(samples) {
  const summary = {};
  const operations = Object.keys(samples[0]);
  for (const sample of samples)
    assert.deepEqual(Object.keys(sample), operations);

  for (const operation of operations) {
    const groups = samples.map((sample) => sample[operation]);
    const size = groups[0].length;
    assert.ok(
      size > 0 &&
        groups.every(
          (group) => group.length === size && group.every(Number.isFinite)
        )
    );
    const centers = groups.map(median);
    const medianMs = median(centers);
    const madMs = median(centers.map((value) => Math.abs(value - medianMs)));
    summary[operation] = {medianMs, madMs};

    if (size > 1) {
      const pooled = groups.flat().sort((a, b) => a - b);
      summary[operation].p95Ms = pooled[Math.ceil(0.95 * pooled.length) - 1];
    }
  }

  return summary;
}

/** One vote per pair, even for operations with many warm samples. */
export function pairedDeltas(base, head) {
  assert.ok(base.length > 0 && base.length === head.length);
  const changes = {};
  for (const [index, before] of base.entries()) {
    const after = head[index];
    assert.deepEqual(Object.keys(before), Object.keys(after));

    for (const [operation, times] of Object.entries(before)) {
      assert.equal(times.length, after[operation].length);
      const a = median(times);
      const b = median(after[operation]);
      const {ms, percent} = (changes[operation] ??= {ms: [], percent: []});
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
