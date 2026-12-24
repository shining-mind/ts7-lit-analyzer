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
const counts: Counter[] = [
  'resolutionChecks',
  'indexPasses',
  'indexFiles',
  'frameworkScans',
  'frameworkFiles',
  'provenanceScans',
  'provenanceFiles',
  'classCollections',
  'recollections',
  'parses',
];

function verifyCount(value: number, label: string) {
  assert.ok(
    Number.isSafeInteger(value) && value >= 0,
    'Missing or invalid ' + label
  );
}

/** Verify the measurement shape and work separately from relative speed. */
export function checkTyping(
  samples: Sample[],
  work: TypingWork,
  repeats: number
) {
  assert.ok(repeats > 0 && repeats % 2 === 0);
  assert.ok(samples.length);
  const summary = summarize(samples);
  function verifySamples(key: string, count: number) {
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
  }

  verifySamples('cold', 1);
  verifySamples('firstCompletion', 1);
  verifySamples('unchanged', names.length * repeats);
  verifySamples('keypress', 7);
  verifySamples('deletion', 1);
  verifySamples('bindingKey', 33);
  verifySamples('bindingDeletion', 1);
  verifySamples('rapid', repeats);
  verifySamples('newReceiver', 1);
  verifySamples('automatic', 4);
  for (const key of [...names, 'method', ...semanticEdits]) {
    verifySamples(key, repeats);
  }

  assert.ok(work?.cold, 'Missing discovery control');
  for (const counter of counts)
    if (counter !== 'recollections')
      verifyCount(work.cold[counter], 'cold ' + counter);
  verifyCount(work.cold.metadataChecks, 'cold metadataChecks');
  verifyCount(work.cold.projectEdges, 'cold projectEdges');
  verifyCount(work.beforeFinalRequest, 'beforeFinalRequest');

  const checkpoints = [...names, 'method', ...semanticEdits].flatMap((key) =>
    Array.from({length: repeats}, (_, index) => key + index)
  );
  for (const key of [
    ...checkpoints,
    'rapid',
    'deletion',
    'bindingDeletion',
    'newReceiver',
    'automatic',
  ]) {
    const block = work[key] as Checkpoint | undefined;
    assert.ok(block, 'Missing typing checkpoint ' + key);
    for (const counter of [
      ...counts,
      'referenceResolutions',
      'retainedQueries',
      'localUpdates',
      'snapshotRequests',
      'metadataChecks',
      'publications',
      'projectEdges',
      'reusedProjectEdges',
    ] as const) {
      verifyCount(block[counter], key + ' ' + counter);
    }
    verifyCount(block.client?.sourceFilesFetched, key + ' source transfers');
    for (const source of Object.values(block.sources))
      verifyCount(source.files, key + ' files');
    assert.ok(
      block.reusedProjectEdges <= block.projectEdges,
      key + ' invalid edge count'
    );
    if (key === 'bindingDeletion')
      assert.ok(
        work.beforeFinalRequest <= block.snapshotRequests,
        'Inconsistent snapshot observations'
      );
    for (const tag of key === 'newReceiver' || key === 'bindingDeletion'
      ? ['x-button', 'x-card-10']
      : ['x-button']) {
      const record: Checkpoint['records'][string] = block.records[tag];
      assert.equal(
        typeof record?.enriched,
        'boolean',
        key + ' missing receiver'
      );
      assert.equal(
        typeof record?.reused,
        'boolean',
        key + ' missing reuse observation'
      );
    }
  }
  return summary;
}
