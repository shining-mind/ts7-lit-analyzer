import assert from 'node:assert/strict';
import {summarize, type Sample} from './statistics.js';

type Counter =
  | 'resolutionChecks'
  | 'indexPasses'
  | 'indexFiles'
  | 'frameworkScans'
  | 'frameworkFiles'
  | 'provenanceScans'
  | 'provenanceFiles'
  | 'classCollections'
  | 'recollections'
  | 'parses';
export type Checkpoint = Record<Counter, number> & {
  referenceResolutions: number;
  retainedQueries: number;
  localUpdates: number;
  snapshotRequests: number;
  metadataChecks: number;
  publications: number;
  projectEdges: number;
  reusedProjectEdges: number;
  records: Record<string, {reused: boolean; enriched: boolean}>;
  client: {sourceFilesFetched: number};
  sources: Record<string, {files: number}>;
};
type Cold = Pick<
  Checkpoint,
  Exclude<Counter, 'recollections'> | 'metadataChecks' | 'projectEdges'
>;
export type TypingWork = {cold: Cold; beforeFinalRequest: number} & Record<
  string,
  unknown
>;

const names = ['tag', 'event', 'property', 'attribute', 'toggle'];
const semanticEdits = ['inferred', 'api', 'incomplete'];
const partial: Counter[] = [
  'frameworkScans',
  'frameworkFiles',
  'provenanceScans',
  'provenanceFiles',
  'classCollections',
];
const local: Counter[] = [
  'resolutionChecks',
  'indexPasses',
  'indexFiles',
  ...partial,
  'recollections',
  'parses',
];

function checkWork(
  work: TypingWork,
  key: string,
  edits: number,
  mayRefreshSource = false
) {
  const block = work[key] as Checkpoint | undefined;
  assert.ok(block, 'Missing typing checkpoint ' + key);
  assert.equal(block.referenceResolutions, 0, key + ' reference resolutions');
  for (const counter of local) {
    // The full index must survive. A semantic edit may replace the
    // contributions of this one source, including its exported class.
    if (mayRefreshSource && partial.includes(counter)) {
      assert.ok(
        [0, 1].includes(block[counter]),
        key + ' ' + counter + ' ' + block[counter]
      );
      continue;
    }
    const expected =
      key === 'newReceiver' && counter === 'classCollections' ? 1 : 0;
    assert.equal(block[counter], expected, key + ' ' + counter);
  }
  assert.equal(block.retainedQueries, 0, key + ' internal reference tracking');
  assert.equal(block.localUpdates, edits, key + ' local updates');
  assert.ok(
    block.snapshotRequests >= edits && block.snapshotRequests <= edits * 2,
    key + ' snapshot requests'
  );
  assert.ok(
    block.metadataChecks > 0 && block.metadataChecks <= edits * 2,
    key + ' metadata checks'
  );
  assert.ok(
    block.publications >= 1 && block.publications <= edits,
    key + ' publications'
  );
  assert.equal(block.projectEdges, work.cold.projectEdges, key + ' membership');
  assert.equal(
    block.reusedProjectEdges,
    block.projectEdges,
    key + ' shared edges'
  );
  assert.equal(
    block.records['x-button'].reused,
    true,
    key + ' receiver identity'
  );
  assert.equal(
    block.records['x-button'].enriched,
    true,
    key + ' receiver semantics'
  );
  assert.ok(
    block.client.sourceFilesFetched <= edits * 2,
    key + ' source transfers'
  );
  for (const kind of ['declaration', 'javascript', 'library']) {
    assert.equal(
      block.sources[kind]?.files ?? 0,
      0,
      key + ' new ' + kind + ' transfers'
    );
  }
}

/** Interactive budgets are fixed expectations for the pinned fixture.
 * The separate instrumented extension never contributes latency samples. */
export function checkTyping(
  samples: Sample[],
  work: TypingWork,
  repeats: number
) {
  assert.ok(repeats > 0 && repeats % 2 === 0);
  assert.ok(samples.length);
  const summary = summarize(samples);
  function budget(key: string, count: number, median: number, tail: number) {
    const timings = samples.flatMap((sample) => sample[key]);
    assert.ok(
      timings.every((value) => Number.isFinite(value) && value >= 0),
      key + ' missing or invalid times'
    );
    assert.equal(timings.length, count * samples.length, key + ' sample count');
    const stats = summary[key];
    // Single operations have one observation per fresh profile.
    stats.p95Ms ??= timings.sort((a, b) => a - b)[
      Math.ceil(0.95 * timings.length) - 1
    ];
    assert.ok(
      stats.medianMs <= median,
      key + ' median ' + stats.medianMs + ' ms exceeds ' + median + ' ms'
    );
    assert.ok(
      stats.p95Ms <= tail,
      key + ' p95 ' + stats.p95Ms + ' ms exceeds ' + tail + ' ms'
    );
  }
  budget('cold', 1, 1200, 2200);
  budget('firstCompletion', 1, 1200, 2200);
  budget('unchanged', names.length * repeats, 6, 12);
  budget('keypress', 7, 8, 20);
  budget('deletion', 1, 25, 50);
  budget('bindingKey', 33, 8, 20);
  budget('bindingDeletion', 1, 25, 50);
  budget('rapid', repeats, 20, 45);
  budget('newReceiver', 1, 35, 65);
  budget('automatic', 4, 30, 55);
  for (const key of [...names, 'method']) budget(key, repeats, 20, 45);
  for (const key of semanticEdits) budget(key, repeats, 30, 55);

  assert.ok(work?.cold?.projectEdges > 0, 'Missing discovery control');
  for (const counter of [
    ...local.filter((key) => key !== 'recollections'),
    'metadataChecks' as const,
  ]) {
    assert.ok(work.cold[counter] > 0, 'Missing control for ' + counter);
  }
  for (const key of [...names, 'method', ...semanticEdits]) {
    for (let i = 0; i < repeats; i++)
      checkWork(work, key + i, 1, semanticEdits.includes(key));
  }
  checkWork(work, 'rapid', repeats);
  checkWork(work, 'deletion', 1);
  checkWork(work, 'bindingDeletion', 1);
  checkWork(work, 'newReceiver', 1);
  // The maximum-wait request must start during the burst. A single
  // acquisition caused by the eventual interactive query is insufficient.
  assert.ok(
    Number.isInteger(work.beforeFinalRequest) &&
      work.beforeFinalRequest >= 1 &&
      (work.bindingDeletion as Checkpoint).snapshotRequests >
        work.beforeFinalRequest,
    'missing maximum-wait or final acquisition'
  );
  // Each of four names and each cleanup has one final update. A real
  // pause between prefix characters may admit one intermediate version.
  const updates = (work.automatic as Checkpoint | undefined)?.localUpdates;
  assert.ok(
    updates !== undefined &&
      Number.isInteger(updates) &&
      updates >= 8 &&
      updates <= 12,
    'automatic updates'
  );
  checkWork(work, 'automatic', updates!);
  assert.equal(
    (work.bindingDeletion as Checkpoint).records['x-card-10'].enriched,
    false,
    'receiver was already enriched'
  );
  assert.equal(
    (work.newReceiver as Checkpoint).records['x-card-10'].enriched,
    true,
    'missing new receiver'
  );
  return summary;
}
