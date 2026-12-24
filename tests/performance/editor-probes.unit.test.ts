import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  acceptedEdits,
  editCount,
  verifyTypingTrace,
  type TraceEvent,
} from './work.js';
import {summarizeImports, type ImportTrial} from './summarize-imports.js';

test('import trial metadata and the six-edit driver agree even without --edits', () => {
  assert.equal(editCount(undefined, true), 6);
  assert.equal(editCount('6', true), 6);
  assert.throws(() => editCount('20', true), /--edits 6/);
  assert.equal(editCount(undefined, false), 20);
  assert.equal(editCount('24', false), 24);
  for (const invalid of ['0', '3', 'abc'])
    assert.throws(() => editCount(invalid, false), /positive even/);
});

const trial = {
  interval: 500,
  kind: 'existing',
  elapsed: 1500,
  longest: 12,
  tree: {ms: 300},
  hostMs: 60,
  work: [],
  edits: [
    {apply: 3, latency: 160, inSlot: true},
    {apply: 2, latency: null, inSlot: false},
    {apply: 1, latency: 520, inSlot: false},
  ],
};
function results(mode: string, ...trials: ImportTrial[]) {
  return {runs: trials.map((item) => ({mode, trials: [item]}))};
}

test('editor import summary counts superseded edits and distinguishes a late final marker', () => {
  const text = summarizeImports([
    results('ts7', trial, {...trial, elapsed: 2500, tree: {ms: 100}}),
    results('legacy', {...trial, tree: null}),
  ]);
  assert.deepEqual(text.split('\n').slice(2), [
    '| 500 | existing | legacy | 1/3 | 2 | 340.0 | 520.0 | 3.0 | – | 4.0 | 12.0 |',
    '| 500 | existing | ts7 | 2/6 | 4 | 340.0 | 520.0 | 3.0 | 10.0 | 3.0 | 12.0 |',
  ]);
});

test('editor import summary excludes instrumented trials and missing delivery state', () => {
  assert.throws(
    () => summarizeImports([results('ts7', {...trial, work: [{}]})]),
    /Keep --work separate/
  );
  assert.throws(
    () =>
      summarizeImports([
        results('ts7', {...trial, edits: [{latency: 90, apply: 1}]}),
      ]),
    /Incomplete delivery/
  );
  const none = summarizeImports([
    results('ts7', {...trial, edits: [trial.edits[1]]}),
  ]);
  assert.match(none, /0\/1 \| 0 \| – \| – \| 2\.0/);
});

test('typed work follows the scheduled run through an early prepared reply', () => {
  const edit = {key: 'eventInsert', version: 4, start: 1, end: 3};
  const counts: Record<string, number | null> = {
    metadataChecks: 2,
    metadataByPath: 0,
    packageProbes: 0,
    sourceFiles: 5,
    sourceLookups: 13,
    resolutionChecks: 0,
    strategyFiles: 0,
    indexFiles: 0,
    classCollections: 0,
    artifactChecks: 0,
    dependencyParses: 0,
    lookupRecords: 0,
    templateLookupRecords: 0,
    checkedFiles: 1,
  };
  const entry = {
    event: 'work.analysis',
    id: 7,
    project: 2,
    events: [6],
    outcome: 'accepted',
    counts,
  };
  const trace: TraceEvent[] = [
    {event: 'work.document', action: 'edit', id: 6, version: 4},
    {event: 'work.scheduled', eventId: 6, project: 2, run: 7},
    {...entry, project: 3, outcome: 'rejected'},
    {
      event: 'work.feature',
      project: 2,
      run: 7,
      version: 4,
      kind: 'completion',
      mode: 'prepared',
      at: 2,
      outcome: 'returned',
      results: 1,
    },
    edit,
    entry,
  ];
  const sample = {times: {cold: [1], eventInsert: [1], eventWarm: [1]}, trace};
  assert.equal(verifyTypingTrace(sample), 1);
  assert.throws(
    () => acceptedEdits([edit, edit], trace, trace),
    /independent run/
  );
  const response = trace.find((e) => e.event === 'work.feature');
  assert.ok(response);
  response.run = 99;
  assert.throws(() => verifyTypingTrace(sample), /missing reply/);
  response.run = 7;
  for (const n of [2237, null, -1]) {
    counts.metadataByPath = n;
    assert.throws(() => verifyTypingTrace(sample), /metadataByPath/);
  }
  counts.metadataByPath = 0;
  counts.packageProbes = 1;
  assert.throws(() => verifyTypingTrace(sample), /packageProbes/);
  counts.packageProbes = 0;
  counts.sourceFiles = 2000;
  assert.throws(() => verifyTypingTrace(sample), /sourceFiles/);
  counts.sourceFiles = 5;
  entry.outcome = 'rejected';
  assert.throws(() => verifyTypingTrace(sample), /Analysis 7/);
  entry.outcome = 'accepted';
  edit.end = 1.5;
  assert.throws(() => verifyTypingTrace(sample), /missing reply/);
});
