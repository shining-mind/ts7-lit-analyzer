import type {Program} from 'typescript/async';
import {AsyncLocalStorage} from 'node:async_hooks';

const counters = [
  'acquisitions',
  'defaultProjects',
  'ownerChecks',
  'physicalChecks',
  'membershipLists',
  'members',
  'sourceLookups',
  'sourceFiles',
  'configLookups',
  'referenceFiles',
  'referenceResolutions',
  'metadataChecks',
  'modeChecks',
  'resolutionChecks',
  'resolutionFallbacks',
  'signatureChecks',
  'signatureSources',
  'signatureEdges',
  'graphModules',
  'graphEdges',
  'orderEntries',
  'provenanceEntries',
  'packageModules',
  'packageProbes',
  'candidateParents',
  'strategyFiles',
  'registrationChecks',
  'registrationReuses',
  'indexFiles',
  'memberOrderChecks',
  'memberReorders',
  'classCollections',
  'exports',
  'dependencyParses',
  'artifactChecks',
  'publicRecords',
  'lookupRecords',
  'templateLookupRecords',
  'relocated',
  'enriched',
  'templateFiles',
  'checkedFiles',
  'queries',
  'mapLookups',
  'mapReads',
  'sourceReads',
  'navigationHits',
  'metadataByPath',
  'templates',
  'cacheHits',
  'preparedNames',
  'templateParses',
  'membershipChecks',
  'sourceVerification',
] as const;
export type WorkCounter = (typeof counters)[number];

export interface AnalyzerWork {
  counts: Partial<Record<WorkCounter, number>>;
  paths: string[];
  decisions: string[];
}

let operations: AsyncLocalStorage<AnalyzerWork> | undefined;

/** Only an opted-in operation owns a trace. The same snapshot may serve
 * different calls and independently cancelled readers at the same time. */
export function withAnalyzerWork<T>(work: AnalyzerWork, run: () => T): T {
  for (const key of counters) work.counts[key] ??= 0;
  operations ??= new AsyncLocalStorage<AnalyzerWork>();
  return operations.run(work, run);
}

/** A prepared batch can receive another request from a separate editor
 * callback. Its reads belong to the batch that owns the snapshot. */
export function bindAnalyzerWork<T>(
  accept: (value: T) => void
): (value: T) => void {
  const storage = operations;
  const owner = storage?.getStore();
  if (!storage || !owner) return accept;
  return (value) => storage.run(owner, accept, value);
}

export function countWork(key: WorkCounter, amount = 1): void {
  const counts = operations?.getStore()?.counts;
  if (counts) counts[key] = (counts[key] ?? 0) + amount;
}

// Scope the distinct-path set to this trace. Do not retain source text or
// report internal paths. Multiple requests can hit the same TS7 client cache.
const sources = new WeakMap<AnalyzerWork, Set<string>>();

export function readProgramSource(program: Program, path: string) {
  const operation = operations?.getStore();
  if (operation) {
    operation.counts.sourceLookups = (operation.counts.sourceLookups ?? 0) + 1;
    let seen = sources.get(operation);
    if (!seen) sources.set(operation, (seen = new Set()));
    seen.add(path);
    operation.counts.sourceFiles = seen.size;
  }
  return program.getSourceFile(path);
}

export function readProgramMetadata(program: Program, path: string) {
  countWork('metadataChecks');
  return program.getSourceFileMetadata(path);
}

export function checkConsumer(path: string): void {
  const work = operations?.getStore();
  if (!work) return;
  countWork('checkedFiles');
  if (work.paths.length < 8) work.paths.push(path);
}

export function decision(reason: string): void {
  const work = operations?.getStore();
  if (work && work.decisions.length < 12) work.decisions.push(reason);
}
