import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  checkConsumer,
  countWork,
  decision,
  withAnalyzerWork,
  type AnalyzerWork,
} from '../dist/embedded.js';

function trace(): AnalyzerWork {
  return {counts: {}, paths: [], decisions: []};
}

test('overlapping work, nested queries and failures stay in the initiating operation', async () => {
  const active = trace();
  const other = trace();
  const nested = trace();
  const release = Promise.withResolvers<void>();
  const first = withAnalyzerWork(active, async () => {
    countWork('metadataChecks', 2);
    checkConsumer('app.ts');
    await release.promise;
    await assert.rejects(
      withAnalyzerWork(nested, async () => {
        await Promise.resolve();
        countWork('queries');
        throw new Error('test interruption');
      }),
      /interruption/
    );
    countWork('resolutionChecks', 3);
    decision('local-implementation');
  });
  const second = withAnalyzerWork(other, async () => {
    await Promise.resolve();
    countWork('acquisitions');
    countWork('metadataChecks', 5);
    for (let i = 0; i < 32; i++) {
      checkConsumer('doc-' + i);
      decision('step-' + i);
    }
    release.resolve();
    await first;
    countWork('resolutionFallbacks');
  });
  await Promise.all([first, second]);
  countWork('metadataChecks', 100);
  checkConsumer('untraced.ts');
  decision('untraced');
  assert.equal(active.counts.metadataChecks, 2);
  assert.equal(active.counts.resolutionChecks, 3);
  assert.equal(active.counts.resolutionFallbacks, 0);
  assert.equal(active.counts.queries, 0);
  assert.equal(active.counts.checkedFiles, 1);
  assert.deepEqual(active.paths, ['app.ts']);
  assert.deepEqual(active.decisions, ['local-implementation']);
  assert.equal(nested.counts.queries, 1);
  assert.equal(nested.counts.resolutionChecks, 0);
  assert.equal(other.counts.queries, 0);
  assert.equal(other.counts.metadataChecks, 5);
  assert.equal(other.counts.resolutionFallbacks, 1);
  assert.equal(other.counts.checkedFiles, 32);
  assert.deepEqual(
    other.paths,
    Array.from({length: 8}, (_, i) => 'doc-' + i)
  );
  assert.deepEqual(
    other.decisions,
    Array.from({length: 12}, (_, i) => 'step-' + i)
  );
});
