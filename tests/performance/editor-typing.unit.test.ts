import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  checkTyping,
  type Checkpoint,
  type TypingWork,
} from './editor-typing.js';
import type {Sample} from './statistics.js';

type TestWork = TypingWork &
  Record<
    `${'tag' | 'event' | 'property' | 'attribute' | 'toggle' | 'method' | 'inferred' | 'api' | 'incomplete'}${number}`,
    Checkpoint
  > & {
    rapid: Checkpoint;
    deletion: Checkpoint;
    bindingDeletion: Checkpoint;
    newReceiver: Checkpoint;
    automatic: Checkpoint;
  };

function control() {
  const repeats = 10;
  const times = (n: number): number[] => Array<number>(n).fill(1);
  const sample: Sample = {
    cold: times(1),
    firstCompletion: times(1),
    unchanged: times(5 * repeats),
    keypress: times(7),
    deletion: times(1),
    bindingKey: times(33),
    bindingDeletion: times(1),
    newReceiver: times(1),
    automatic: times(4),
    rapid: times(repeats),
  };
  function edits(size: number): Checkpoint {
    return {
      resolutionChecks: 0,
      metadataChecks: 2 * size,
      frameworkScans: 0,
      frameworkFiles: 0,
      provenanceFiles: 0,
      referenceResolutions: 0,
      provenanceScans: 0,
      indexPasses: 0,
      indexFiles: 0,
      classCollections: 0,
      recollections: 0,
      parses: 0,
      retainedQueries: 0,
      localUpdates: size,
      snapshotRequests: size,
      publications: 1,
      projectEdges: 7,
      reusedProjectEdges: 7,
      records: {'x-button': {enriched: true, reused: true}},
      client: {sourceFilesFetched: size},
      sources: {},
    };
  }
  const work: TestWork = {
    cold: {
      projectEdges: 7,
      resolutionChecks: 7,
      metadataChecks: 12,
      indexPasses: 1,
      indexFiles: 8,
      frameworkScans: 1,
      frameworkFiles: 8,
      provenanceFiles: 8,
      provenanceScans: 1,
      classCollections: 3,
      parses: 2,
    },
    beforeFinalRequest: 0,
    rapid: edits(repeats),
    deletion: edits(1),
    bindingDeletion: edits(1),
    newReceiver: edits(1),
    automatic: edits(8),
  };
  for (const name of [
    'tag',
    'event',
    'property',
    'attribute',
    'toggle',
  ] as const) {
    sample[name] = times(repeats);
    for (let i = 0; i < repeats; i++) work[`${name}${i}`] = edits(1);
  }
  for (const name of ['method', 'inferred', 'api', 'incomplete'] as const) {
    sample[name] = times(repeats);
    for (let i = 0; i < repeats; i++) {
      const current = edits(1);
      if (name !== 'method') {
        current.frameworkFiles = 1;
        current.frameworkScans = 1;
        current.provenanceFiles = 1;
        current.provenanceScans = 1;
        current.classCollections = 1;
      }
      work[`${name}${i}`] = current;
    }
  }
  work.rapid = edits(repeats);
  work.deletion = edits(1);
  work.bindingDeletion = edits(1);
  work.beforeFinalRequest = 1;
  work.bindingDeletion.snapshotRequests = 2;
  work.bindingDeletion.records['x-card-10'] = {enriched: false, reused: true};
  work.newReceiver = edits(1);
  work.automatic = edits(8);
  work.newReceiver.classCollections = 1;
  work.newReceiver.records['x-card-10'] = {enriched: true, reused: false};
  return {sample, work, run: () => checkTyping([sample], work, repeats)};
}

test('typing budgets separate first use, updates, unmodified requests and deletion', () => {
  const {run} = control();
  assert.equal(run().firstCompletion.p95Ms, 1);
  for (const [key, metric] of [
    ['cold', 'median'],
    ['firstCompletion', 'median'],
    ['event', 'p95'],
    ['tag', 'median'],
    ['property', 'p95'],
    ['attribute', 'median'],
    ['toggle', 'p95'],
    ['rapid', 'p95'],
    ['method', 'p95'],
    ['inferred', 'median'],
    ['api', 'p95'],
    ['incomplete', 'median'],
    ['unchanged', 'median'],
    ['newReceiver', 'median'],
    ['automatic', 'p95'],
    ['bindingKey', 'p95'],
    ['bindingDeletion', 'median'],
    ['deletion', 'p95'],
    ['keypress', 'p95'],
  ]) {
    const {sample, run} = control();
    if (metric === 'p95' && sample[key].length > 1)
      sample[key].fill(5000, 0, Math.floor(sample[key].length * 0.05) + 1);
    else sample[key].fill(5000);
    assert.throws(
      run,
      new RegExp(key + ' ' + (sample[key].length === 1 ? 'median' : metric))
    );
  }
  const {sample, run: incomplete} = control();
  sample.property.pop();
  assert.throws(incomplete, /property sample count/);
});

test('record identity alone cannot hide extra discovery or missing instrumentation', () => {
  for (const change of [
    (work: TestWork) => {
      delete (work.cold as Partial<typeof work.cold>).metadataChecks;
    },
    (work: TestWork) => {
      delete work.toggle1;
    },
    (work: TestWork) => {
      delete (work.event9 as Partial<Checkpoint>).provenanceScans;
    },
    (work: TestWork) => {
      work.rapid.resolutionChecks++;
    },
    (work: TestWork) => {
      work.rapid.retainedQueries++;
    },
    (work: TestWork) => {
      work.rapid.metadataChecks = 400;
    },
    (work: TestWork) => {
      work.tag0.indexPasses++;
    },
    (work: TestWork) => {
      work.attribute3.parses++;
    },
    (work: TestWork) => {
      work.property1.classCollections++;
    },
    (work: TestWork) => {
      work.method1.indexFiles++;
    },
    (work: TestWork) => {
      work.inferred1.metadataChecks++;
    },
    (work: TestWork) => {
      work.api1.frameworkFiles++;
    },
    (work: TestWork) => {
      work.incomplete1.provenanceFiles++;
    },
    (work: TestWork) => {
      work.inferred1.indexPasses++;
    },
    (work: TestWork) => {
      work.method0.referenceResolutions++;
    },
    (work: TestWork) => {
      work.api0.classCollections++;
    },
    (work: TestWork) => {
      work.incomplete0.resolutionChecks++;
    },
    (work: TestWork) => {
      work.api0.records['x-button'].reused = false;
    },
    (work: TestWork) => {
      work.deletion.frameworkScans++;
    },
    (work: TestWork) => {
      work.deletion.sources.declaration = {files: 1};
    },
    (work: TestWork) => {
      work.deletion.records['x-button'].reused = false;
    },
    (work: TestWork) => {
      work.rapid.reusedProjectEdges--;
    },
    (work: TestWork) => {
      work.rapid.publications = 0;
    },
    (work: TestWork) => {
      work.beforeFinalRequest = 0;
    },
    (work: TestWork) => {
      work.bindingDeletion.snapshotRequests = 1;
    },
    (work: TestWork) => {
      work.automatic.localUpdates = 7;
    },
    (work: TestWork) => {
      work.automatic.localUpdates = 13;
    },
    (work: TestWork) => {
      work.automatic.resolutionChecks++;
    },
    (work: TestWork) => {
      work.newReceiver.classCollections++;
    },
    (work: TestWork) => {
      work.newReceiver.provenanceScans++;
    },
    (work: TestWork) => {
      work.newReceiver.records['x-card-10'].enriched = false;
    },
  ]) {
    const {work, run} = control();
    change(work);
    assert.throws(run, assert.AssertionError);
  }
});
