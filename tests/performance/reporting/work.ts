import type {Observations} from '../types.js';

// Keep process IDs, generation numbers, durations and fixture sizes out of work totals.
const counters = new Set([
  'requestCount',
  'bytesSent',
  'bytesReceived',
  'nodesMaterialized',
  'nodesFetched',
  'sourceFilesFetched',
  'reads',
  'bytes',
  'parses',
  'passes',
  'configured',
  'consumerBuilds',
  'supplementary',
  'clients',
  'released',
  'snapshotRequests',
  'resolutionChecks',
  'metadataChecks',
  'frameworkScans',
  'provenanceScans',
  'frameworkFiles',
  'provenanceFiles',
  'referenceResolutions',
  'localUpdates',
  'retainedQueries',
  'indexPasses',
  'indexFiles',
  'classCollections',
  'recollections',
  'publications',
  'reusedRecords',
  'projectEdges',
  'reusedProjectEdges',
  'warmChecks',
  'beforeFinalRequest',
  'maps',
  'sources',
  'decodes',
  'syntax',
  'releases',
  'projects',
  'files',
  'distinct',
  'duplicates',
  'nodes',
]);

function counts(input: Observations) {
  const values = new Map<string, number>();
  function visit(item: Observations, path: string) {
    for (const [name, value] of Object.entries(item)) {
      const field = path + name;
      if (typeof value === 'number' && counters.has(name)) {
        values.set(field, value);
      } else if (Array.isArray(value)) {
        if (name === 'checkedFiles' || name === 'trace')
          values.set(field, value.length);
        if (name === 'work' || name === 'warm') {
          for (const event of [
            'start',
            'attempt',
            'check',
            'accepted',
            'clear',
          ]) {
            values.set(
              field + '.' + event,
              value.filter((row) => Array.isArray(row) && row[0] === event)
                .length
            );
          }
        }
      } else if (value && typeof value === 'object') {
        visit(value as Observations, field + '.');
      }
    }
  }
  visit(input, '');
  return values;
}

/** One observation per side. These differences never classify a scenario. */
export function compareWork(base: Observations, head: Observations) {
  const before = counts(base);
  const after = counts(head);
  return Object.fromEntries(
    [...new Set([...before.keys(), ...after.keys()])].map((key) => {
      const a = before.get(key) ?? null;
      const b = after.get(key) ?? null;
      return [
        key,
        {base: a, head: b, delta: a === null || b === null ? null : b - a},
      ];
    })
  );
}
