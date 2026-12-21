import assert from 'node:assert/strict';
import test from 'node:test';
import {checkTyping} from './editor-typing.mjs';

function control() {
  const repeats = 10;
  const times = (n) => Array(n).fill(1);
  const sample = {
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
  const work = {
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
  };
  function edits(size) {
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
  for (const name of ['tag', 'event', 'property', 'attribute', 'toggle']) {
    sample[name] = times(repeats);
    for (let i = 0; i < repeats; i++) work[name + i] = edits(1);
  }
  for (const name of ['method', 'inferred', 'api', 'incomplete']) {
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
      work[name + i] = current;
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
    (work) => {
      delete work.cold.metadataChecks;
    },
    (work) => {
      delete work.toggle1;
    },
    (work) => {
      delete work.event9.provenanceScans;
    },
    (work) => {
      work.rapid.resolutionChecks++;
    },
    (work) => {
      work.rapid.retainedQueries++;
    },
    (work) => {
      work.rapid.metadataChecks = 400;
    },
    (work) => {
      work.tag0.indexPasses++;
    },
    (work) => {
      work.attribute3.parses++;
    },
    (work) => {
      work.property1.classCollections++;
    },
    (work) => {
      work.method1.indexFiles++;
    },
    (work) => {
      work.inferred1.metadataChecks++;
    },
    (work) => {
      work.api1.frameworkFiles++;
    },
    (work) => {
      work.incomplete1.provenanceFiles++;
    },
    (work) => {
      work.inferred1.indexPasses++;
    },
    (work) => {
      work.method0.referenceResolutions++;
    },
    (work) => {
      work.api0.classCollections++;
    },
    (work) => {
      work.incomplete0.resolutionChecks++;
    },
    (work) => {
      work.api0.records['x-button'].reused = false;
    },
    (work) => {
      work.deletion.frameworkScans++;
    },
    (work) => {
      work.deletion.sources.declaration = {files: 1};
    },
    (work) => {
      work.deletion.records['x-button'].reused = false;
    },
    (work) => {
      work.rapid.reusedProjectEdges--;
    },
    (work) => {
      work.rapid.publications = 0;
    },
    (work) => {
      work.beforeFinalRequest = 0;
    },
    (work) => {
      work.bindingDeletion.snapshotRequests = 1;
    },
    (work) => {
      work.automatic.localUpdates = 7;
    },
    (work) => {
      work.automatic.localUpdates = 13;
    },
    (work) => {
      work.automatic.resolutionChecks++;
    },
    (work) => {
      work.newReceiver.classCollections++;
    },
    (work) => {
      work.newReceiver.provenanceScans++;
    },
    (work) => {
      work.newReceiver.records['x-card-10'].enriched = false;
    },
  ]) {
    const {work, run} = control();
    change(work);
    assert.throws(run, assert.AssertionError);
  }
});
