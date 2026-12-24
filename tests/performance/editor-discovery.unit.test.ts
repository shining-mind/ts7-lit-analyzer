import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  observeDiscovery,
  type DiscoveryConnection,
  type DiscoveryRecord,
} from './editor/discovery-counters.js';

test('discovery counts actual recollection separately from identity and rejected work', async () => {
  class ServerAnalysis {
    host = {connection: {} as DiscoveryConnection};
    publish(_run: object, _view: object, accepted: string) {
      return accepted;
    }
  }

  class SnapshotFactory {
    async build(edge: object) {
      return {graph: {modules: [{dependencies: [edge]}]}};
    }
  }

  class TimingCollector {
    count = 0;
    record() {
      this.count++;
    }
    getInfo() {
      return {
        totals: {
          requestCount: this.count,
          bytesSent: this.count * 2,
          bytesReceived: this.count * 3,
          sourceFilesFetched: this.count,
          nodesMaterialized: this.count * 4,
        },
      };
    }
  }

  class RegistrationIndex {
    refresh(_context: {sourceFiles: object[]}) {}
  }
  class ComponentCollector {
    collectClass(_target: DiscoveryRecord) {}
  }
  class TemplateAnalysisSessionImpl {
    checkFile(_source: {fileName: string}) {}
  }
  class Program {
    getResolvedModule() {}
    getResolvedModuleFromModuleSpecifier() {}
  }
  class API {
    getCurrentLanguageServerSnapshot() {}
    createSourceFile(_file: string) {}
  }

  const transfer = observeDiscovery({
    ServerAnalysis,
    SnapshotFactory,
    RegistrationIndex,
    ComponentCollector,
    Program,
    API,
    TimingCollector,
    TemplateAnalysisSessionImpl,
  });
  const snapshots = new SnapshotFactory();
  const client = new TimingCollector();
  const host = new ServerAnalysis();
  const collector = new ComponentCollector();
  const create = (id: number): DiscoveryRecord => ({
    declarationEvidence: {id},
    members: [{memberName: 'count'}],
  });
  const button = create(1);
  const input = create(2);
  const view = (table: DiscoveryRecord) => ({
    byTagName: (name: string) =>
      (
        ({'x-button': button, 'x-input': input, 'x-table': table}) as Record<
          string,
          DiscoveryRecord
        >
      )[name],
  });

  const edge = {};
  const api = new API();
  api.getCurrentLanguageServerSnapshot();
  api.createSourceFile('input.ts');
  api.createSourceFile('element.mjs');
  api.createSourceFile('index.js');
  client.record();
  client.record();
  await snapshots.build(edge);
  new RegistrationIndex().refresh({sourceFiles: [{}, {}]});
  collector.collectClass(button);
  host.publish({}, view(create(3)), 'accepted');

  new TemplateAnalysisSessionImpl().checkFile({fileName: '/src/a.ts'});
  transfer('frameworkScans', 2);
  transfer('frameworkScans', 1);
  transfer('provenanceScans', 4);
  new Program().getResolvedModuleFromModuleSpecifier();
  transfer('/lib.dom.d.ts', 120);
  transfer('/lib.dom.d.ts', 120);
  transfer('/lib.es5.d.ts', 50);
  transfer('/lib.dom.d.ts');
  const pending = host.host.connection.checksSinceCheckpoint();
  assert.deepEqual(pending, ['a.ts']);
  pending.length = 0;
  const first = host.host.connection.discoveryCheckpoint();
  assert.equal(first.snapshotRequests, 1);
  assert.equal(first.parses, 2);
  assert.deepEqual(host.host.connection.checksSinceCheckpoint(), []);
  assert.deepEqual(first.sources.library, {
    files: 3,
    bytes: 290,
    distinct: 2,
    duplicates: 1,
    nodes: 1,
  });
  assert.deepEqual(first.checkedFiles, ['a.ts']);
  assert.equal(first.indexPasses, 1);
  assert.equal(first.frameworkScans, 2);
  assert.equal(first.frameworkFiles, 3);
  assert.equal(first.provenanceFiles, 4);
  assert.equal(first.referenceResolutions, 1);
  assert.equal(first.indexFiles, 2);
  assert.equal(first.client.sourceFilesFetched, 2);
  assert.equal(first.reusedRecords, 0);
  assert.equal(first.recollections, 0);

  client.record();
  await snapshots.build({});
  collector.collectClass(button);
  assert.equal(host.publish({}, view(create(3)), 'partial'), 'partial');
  assert.throws(() => host.host.connection.discoveryCheckpoint(), /Incomplete/);
  await snapshots.build(edge);
  new Program().getResolvedModule();
  collector.collectClass(create(3));
  host.publish({}, view(create(3)), 'accepted');

  transfer('/lib.es5.d.ts', 50);
  const next = host.host.connection.discoveryCheckpoint();
  assert.equal(next.snapshotRequests, 0);
  assert.equal(next.parses, 0);
  assert.deepEqual(next.sources.library, {
    files: 1,
    bytes: 50,
    distinct: 1,
    duplicates: 0,
    nodes: 0,
  });
  assert.deepEqual(next.checkedFiles, []);
  assert.equal(next.indexPasses, 0);
  assert.equal(next.frameworkFiles, 0);
  assert.equal(next.referenceResolutions, 0);
  assert.equal(next.client.sourceFilesFetched, 1);
  assert.equal(next.reusedRecords, 2);
  assert.equal(next.records['x-table'].reused, false);
  assert.equal(next.resolutionChecks, 1);
  assert.equal(next.reusedProjectEdges, 1);
  assert.equal(next.classCollections, 2);
  assert.equal(next.recollections, 2);
  assert.equal(next.publications, 1);
});
