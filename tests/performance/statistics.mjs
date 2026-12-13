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
