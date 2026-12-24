import assert from 'node:assert/strict';

export type TraceEvent = {
  key?: string;
  version?: number;
  start?: number;
  end?: number;
  event?: string;
  action?: string;
  id?: number;
  eventId?: number;
  run?: number;
  project?: number;
  events?: number[];
  outcome?: string;
  kind?: string;
  mode?: string;
  at?: number;
  results?: number;
  counts?: Record<string, number | null>;
};

/** Each import series has six distinct fixture modules. Keep its saved
 * sample count and the driver's actual sequence in agreement. */
export function editCount(
  value: string | number | undefined,
  imports: boolean
) {
  const count = Number(value ?? (imports ? 6 : 20));
  if (imports) assert.equal(count, 6, 'Import trials require --edits 6');
  else
    assert.ok(
      Number.isSafeInteger(count) && count > 0 && count % 2 === 0,
      'Expected a positive even --edits count'
    );
  return count;
}

/** Match by version and project run. A prepared answer can precede
 * publication and a previous analysis can complete during a later edit. */
export function acceptedEdits(
  edits: TraceEvent[],
  events: TraceEvent[],
  analyses: TraceEvent[]
) {
  const matched = new Set();
  return edits.map(({version}) => {
    const trigger = events.find(
      (e) =>
        e.event === 'work.document' &&
        e.action === 'edit' &&
        e.version === version
    );
    assert.ok(trigger, 'Missing edit for version ' + version);
    const scheduled = events.find(
      (e) => e.event === 'work.scheduled' && e.eventId === trigger.id
    );
    assert.ok(scheduled, 'Missing schedule for edit ' + trigger.id);
    const result = analyses.find(
      (row) =>
        row.event === 'work.analysis' &&
        row.id === scheduled.run &&
        row.project === scheduled.project
    );
    assert.ok(
      result?.events?.includes(trigger.id!),
      'Missing analysis for edit ' + trigger.id
    );
    assert.ok(result);
    assert.equal(result.outcome, 'accepted', 'Analysis ' + result.id);
    assert.ok(
      !matched.has(result),
      'Expected an independent run for version ' + version
    );
    matched.add(result);
    return result;
  });
}

/** The trace has one open consumer and only one import that can change. */
export function verifyTypingTrace({
  trace,
  times,
}: {
  trace: TraceEvent[];
  times: Record<string, number[]>;
}) {
  const edits = trace.filter((e) => e.key);
  const expected = Object.entries(times)
    .filter(([name]) => name !== 'cold' && !name.endsWith('Warm'))
    .reduce((n, [, samples]) => n + samples.length, 0);
  assert.ok(expected > 0);
  assert.equal(edits.length, expected);
  const runs = acceptedEdits(edits, trace, trace);
  for (const [i, {key, version, start, end}] of edits.entries()) {
    const {counts, project, id} = runs[i]!;
    assert.ok(counts);
    const label = key + ' version ' + version;
    assert.ok(
      trace.some(
        (e) =>
          e.event === 'work.feature' &&
          e.project === project &&
          e.run === id &&
          e.version === version &&
          e.kind === 'completion' &&
          e.at! >= start! &&
          e.at! <= end! &&
          e.outcome === 'returned' &&
          e.results! > 0
      ),
      label + ' missing reply'
    );
    const changedDeclaration = [
      'inferred',
      'api',
      'incomplete',
      'comment',
    ].includes(key!);
    const limits = {
      metadataChecks: 2,
      metadataByPath: 0,
      packageProbes: 0,
      sourceFiles: 8,
      sourceLookups: 32,
      resolutionChecks: Number(key === 'import'),
      strategyFiles: Number(changedDeclaration),
      indexFiles: Number(changedDeclaration),
      classCollections: 0,
      artifactChecks: 0,
      dependencyParses: 0,
      lookupRecords: 0,
      templateLookupRecords: 0,
    };
    assert.equal(counts.checkedFiles, 1, label);
    for (const [field, limit] of Object.entries(limits)) {
      assert.ok(
        Number.isSafeInteger(counts[field]) &&
          counts[field]! >= 0 &&
          counts[field]! <= limit,
        label + ' ' + field + ' ' + counts[field] + ' outside 0…' + limit
      );
    }
  }
  return runs.length;
}
