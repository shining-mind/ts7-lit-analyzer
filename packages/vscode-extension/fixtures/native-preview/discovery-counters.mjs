import assert from 'node:assert/strict';
import {basename} from 'node:path';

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
    checkedFiles: [],
    indexPasses: 0,
    indexFiles: 0,
    classCollections: 0,
    recollections: 0,
    publications: 0,
    parses: 0,
    sources: {},
  };
}

function before(type, method, count) {
  const operation = type.prototype[method];
  assert.equal(
    typeof operation,
    'function',
    'Missing benchmark hook ' + method
  );
  type.prototype[method] = function (...args) {
    count.call(this, ...args);
    return operation.apply(this, args);
  };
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
}) {
  let work = emptyWork();
  const transferred = new Set();
  let collector;
  let previousTotals = {};
  let previousEdges = new WeakSet();
  let previousRecords = new WeakSet();
  let enriched = new Set();
  let edges;
  let published;

  before(TimingCollector, 'record', function () {
    collector ??= this;
    assert.equal(this, collector, 'Unexpected second TypeScript client');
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
    before(API, 'createSourceFile', (file) => {
      if (/\.[cm]?js$/.test(file)) work.parses++;
    });
  }
  if (LazyQueryTracker)
    before(LazyQueryTracker, 'track', () => work.retainedQueries++);
  before(TemplateAnalysisSessionImpl, 'checkFile', ({fileName}) => {
    work.checkedFiles.push(basename(fileName));
  });
  before(RegistrationIndex, 'refresh', (context) => {
    work.indexPasses++;
    work.indexFiles += context.sourceFiles.length;
  });
  before(ComponentCollector, 'collectClass', (target) => {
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
    }
    return accepted;
  };

  function checkpoint() {
    assert.ok(
      published && edges && collector,
      'Incomplete discovery observation'
    );
    const {totals} = collector.getInfo();
    const client = {};
    for (const key of [
      'requestCount',
      'bytesSent',
      'bytesReceived',
      'sourceFilesFetched',
      'nodesMaterialized',
    ]) {
      client[key] = totals[key] - (previousTotals[key] ?? 0);
    }

    const records = {};
    const current = [];
    const tags =
      process.env.LIT_PERF_TYPING === '1'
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
        bytes;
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
