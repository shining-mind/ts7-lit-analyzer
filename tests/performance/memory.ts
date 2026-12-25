import assert from 'node:assert/strict';
import type {Observations} from './types.js';

export const warmup = 4;
export const cycles = 40;
export const controls = ['template', 'edit', 'large', 'large-member'];
export const sustained = ['memory-sustained'];

type Checkpoint = {heapUsed: number; rss: number; nativeRss: number};
type Trial = {
  spawned: number;
  remainingChildren: number;
  samples: Record<string, Checkpoint>;
  hostPeakRssBytes: number;
  sampledNativeRssBytes: number | null;
};

// Only matched, live checkpoints are comparable. Peaks remain descriptive.
export function memoryMetrics(names: string[], observations: Observations) {
  assert.deepEqual(
    Object.keys(observations),
    names,
    'Different memory workloads'
  );
  const metrics: Record<string, number> = {};
  for (const name of names) {
    const trial = observations[name] as Trial;
    assert.equal(trial.spawned, 1, 'Expected one native child');
    assert.equal(
      trial.remainingChildren,
      0,
      'Native client outlived its owner'
    );
    assert.ok(trial.samples.disposed, 'Missing disposal checkpoint');
    const points =
      name === 'memory-sustained'
        ? ['cycle0', 'cycle' + cycles / 2, 'afterWork']
        : ['afterWork'];
    for (const point of points) {
      const sample = trial.samples[point];
      assert.ok(sample, 'Missing checkpoint ' + point);
      const prefix = name + '.' + point + '.';
      metrics[prefix + 'driver.heap'] = sample.heapUsed;
      metrics[prefix + 'driver.rss'] = sample.rss;
      metrics[prefix + 'native.rss'] = sample.nativeRss;
    }
  }
  return metrics;
}
