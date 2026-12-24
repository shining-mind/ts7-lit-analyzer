import assert from 'node:assert/strict';
import {basename} from 'node:path';

export type DiscoveryRecord = {
  declarationEvidence: {id: number};
  members: {memberName: string}[];
};
export type DiscoveryView = {
  byTagName(name: string): DiscoveryRecord | undefined;
};
export type DiscoveryCheckpoint = {
  sources: Record<
    string,
    {
      files: number;
      bytes: number;
      distinct: number;
      duplicates: number;
      nodes: number;
    }
  >;
  checkedFiles: string[];
  indexPasses: number;
  frameworkScans: number;
  frameworkFiles: number;
  provenanceFiles: number;
  referenceResolutions: number;
  indexFiles: number;
  client: {sourceFilesFetched: number};
  reusedRecords: number;
  recollections: number;
  records: Record<string, {reused: boolean; enriched: boolean}>;
  resolutionChecks: number;
  reusedProjectEdges: number;
  classCollections: number;
  publications: number;
  localUpdates: number;
  metadataChecks: number;
  provenanceScans: number;
  retainedQueries: number;
  projectEdges: number;
};
export type DiscoveryConnection = {
  discoveryCheckpoint(): DiscoveryCheckpoint;
  checksSinceCheckpoint(): string[];
};
type Totals = {
  requestCount: number;
  bytesSent: number;
  bytesReceived: number;
  sourceFilesFetched: number;
  nodesMaterialized: number;
};
type Graph = {modules: {dependencies: object[]}[]};
type Snapshot = {graph: Graph; indexGraph?: Graph};
type CounterHooks = {
  ServerAnalysis: {
    prototype: {
      host: {
        connection: DiscoveryConnection & {pendingSnapshotCount?: () => number};
      };
      publish(run: object, view: DiscoveryView, ...args: unknown[]): string;
    };
  };
  SnapshotFactory: {
    prototype: {
      build(...args: unknown[]): Promise<Snapshot>;
      reuse?: (...args: unknown[]) => Snapshot;
    };
  };
  RegistrationIndex: {
    prototype: {refresh(context: {sourceFiles: object[]}): void};
  };
  ComponentCollector: {
    prototype: {collectClass(target: DiscoveryRecord): void};
  };
  Program: {
    prototype: {
      getResolvedModule(...args: unknown[]): unknown;
      getResolvedModuleFromModuleSpecifier?: (...args: unknown[]) => unknown;
      getSourceFileMetadata?: (...args: unknown[]) => unknown;
    };
  };
  API: {
    prototype: {
      getCurrentLanguageServerSnapshot(...args: unknown[]): unknown;
      createSourceFile?: (file: string, ...args: unknown[]) => unknown;
    };
  };
  TimingCollector: {
    prototype: {
      record(...args: unknown[]): unknown;
      getInfo(): {totals: Totals};
    };
  };
  LazyQueryTracker?: {prototype: {track(...args: unknown[]): unknown}};
  TemplateAnalysisSessionImpl: {
    prototype: {checkFile(source: {fileName: string}): void};
  };
};

type SourceCount = {
  files: number;
  bytes: number;
  distinct: number;
  duplicates: number;
  nodes: number;
};
function emptyWork() {
  return {
    snapshotRequests: 0,
    resolutionChecks: 0,
    metadataChecks: 0,
    frameworkScans: 0,
    provenanceScans: 0,
    frameworkFiles: 0,
    provenanceFiles: 0,
    referenceResolutions: 0,
    localUpdates: 0,
    retainedQueries: 0,
    checkedFiles: [] as string[],
    indexPasses: 0,
    indexFiles: 0,
    classCollections: 0,
    recollections: 0,
    publications: 0,
    parses: 0,
    sources: {} as Record<string, SourceCount>,
  };
}

function before<T, A extends unknown[], R>(
  type: {prototype: T},
  method: keyof T,
  count: (this: T, ...args: A) => void
): void {
  const operation = type.prototype[method];
  assert.equal(
    typeof operation,
    'function',
    'Missing benchmark hook ' + String(method)
  );
  const original = operation as (this: T, ...args: A) => R;
  type.prototype[method] = function (this: T, ...args: A) {
    count.call(this, ...args);
    return original.apply(this, args);
  } as T[keyof T];
}

/** Only installed in a disposable copy of the development extension. */
export function observeDiscovery({
  ServerAnalysis,
  SnapshotFactory,
  RegistrationIndex,
  ComponentCollector,
  Program,
  API,
  TimingCollector,
  LazyQueryTracker,
  TemplateAnalysisSessionImpl,
}: CounterHooks): (name: string, bytes?: number) => void {
  let work = emptyWork();
  const transferred = new Set<string>();
  let collector: CounterHooks['TimingCollector']['prototype'] | undefined;
  let previousTotals: Partial<Totals> = {};
  let previousEdges = new WeakSet<object>();
  let previousRecords = new WeakSet<DiscoveryRecord>();
  let enriched = new Set<number>();
  let edges: object[] | undefined;
  let published: DiscoveryView | undefined;

  function recordCollector(
    value: CounterHooks['TimingCollector']['prototype']
  ) {
    collector ??= value;
    assert.equal(value, collector, 'Unexpected second TypeScript client');
  }

  before(TimingCollector, 'record', function () {
    recordCollector(this);
  });
  before(
    API,
    'getCurrentLanguageServerSnapshot',
    () => work.snapshotRequests++
  );
  before(Program, 'getResolvedModule', () => work.resolutionChecks++);
  if (Program.prototype.getResolvedModuleFromModuleSpecifier) {
    before(
      Program,
      'getResolvedModuleFromModuleSpecifier',
      () => work.referenceResolutions++
    );
  }
  if (Program.prototype.getSourceFileMetadata) {
    before(Program, 'getSourceFileMetadata', () => work.metadataChecks++);
  }
  if (API.prototype.createSourceFile) {
    before(API, 'createSourceFile', (file: string) => {
      if (/\.[cm]?js$/.test(file)) work.parses++;
    });
  }
  if (LazyQueryTracker)
    before(LazyQueryTracker, 'track', () => work.retainedQueries++);
  before(
    TemplateAnalysisSessionImpl,
    'checkFile',
    ({fileName}: {fileName: string}) => {
      work.checkedFiles.push(basename(fileName));
    }
  );
  before(RegistrationIndex, 'refresh', (context: {sourceFiles: object[]}) => {
    work.indexPasses++;
    work.indexFiles += context.sourceFiles.length;
  });
  before(ComponentCollector, 'collectClass', (target: DiscoveryRecord) => {
    work.classCollections++;
    if (enriched.has(target.declarationEvidence.id)) {
      work.recollections++;
    }
  });

  if (SnapshotFactory.prototype.reuse) {
    const reuse = SnapshotFactory.prototype.reuse;
    SnapshotFactory.prototype.reuse = function (...args) {
      const snapshot = reuse.apply(this, args);
      work.localUpdates++;
      const graph = snapshot.indexGraph ?? snapshot.graph;
      edges = graph.modules.flatMap((module) => module.dependencies);
      return snapshot;
    };
  }
  const build = SnapshotFactory.prototype.build;
  SnapshotFactory.prototype.build = async function (...args) {
    const snapshot = await build.apply(this, args);
    const graph = snapshot.indexGraph ?? snapshot.graph;
    edges = graph.modules.flatMap((module) => module.dependencies);
    return snapshot;
  };

  const publish = ServerAnalysis.prototype.publish;
  ServerAnalysis.prototype.publish = function (run, view, ...args) {
    const accepted = publish.call(this, run, view, ...args);
    if (accepted === 'accepted') {
      work.publications++;
      published = view;
      this.host.connection.pendingSnapshotCount = () => work.snapshotRequests;
      this.host.connection.discoveryCheckpoint = checkpoint;
      this.host.connection.checksSinceCheckpoint = () => [...work.checkedFiles];
    }
    return accepted;
  };

  function checkpoint() {
    assert.ok(
      published && edges && collector,
      'Incomplete discovery observation'
    );
    const {totals} = collector.getInfo();
    const client: Totals = {
      requestCount: 0,
      bytesSent: 0,
      bytesReceived: 0,
      sourceFilesFetched: 0,
      nodesMaterialized: 0,
    };
    for (const key of [
      'requestCount',
      'bytesSent',
      'bytesReceived',
      'sourceFilesFetched',
      'nodesMaterialized',
    ] as const) {
      client[key] = totals[key] - (previousTotals[key] ?? 0);
    }

    const records: Record<string, {reused: boolean; enriched: boolean}> = {};
    const current: DiscoveryRecord[] = [];
    const tags =
      process.env.LIT_PERF_CATALOG === '1'
        ? ['x-counter']
        : process.env.LIT_PERF_TYPING === '1'
          ? ['x-button', 'x-card-10']
          : ['x-button', 'x-input', 'x-table'];
    for (const tag of tags) {
      const record = published.byTagName(tag);
      assert.ok(record, 'Missing registration for ' + tag);
      current.push(record);
      records[tag] = {
        reused: previousRecords.has(record),
        enriched: record.members.some(
          (member) => member.memberName === 'count'
        ),
      };
    }

    const result = {
      ...work,
      records,
      reusedRecords: current.filter((record) => previousRecords.has(record))
        .length,
      projectEdges: edges.length,
      reusedProjectEdges: edges.filter((edge) => previousEdges.has(edge))
        .length,
      client,
    };
    enriched = new Set(
      current
        .filter((record) => record.members.length)
        .map((record) => record.declarationEvidence.id)
    );
    previousTotals = totals;
    previousRecords = new WeakSet(current);
    previousEdges = new WeakSet(edges);
    published = undefined;
    edges = undefined;
    work = emptyWork();
    transferred.clear();
    return result;
  }

  return (name, bytes) => {
    if (name === 'frameworkScans' || name === 'provenanceScans') {
      work[name]++;
      work[name === 'frameworkScans' ? 'frameworkFiles' : 'provenanceFiles'] +=
        bytes!;
      return;
    }
    const kind = /[/\\]lib(\.[^/\\]+)?\.d\.ts$/.test(name)
      ? 'library'
      : /\.d\.[cm]?ts$/.test(name)
        ? 'declaration'
        : /\.[cm]?js$/.test(name)
          ? 'javascript'
          : 'source';
    const group = (work.sources[kind] ??= {
      files: 0,
      bytes: 0,
      distinct: 0,
      duplicates: 0,
      nodes: 0,
    });
    if (bytes === undefined) {
      group.nodes++;
      return;
    }
    if (transferred.has(name)) group.duplicates++;
    else {
      transferred.add(name);
      group.distinct++;
    }
    group.files++;
    group.bytes += bytes;
  };
}
