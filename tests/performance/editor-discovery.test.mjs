import assert from 'node:assert/strict';
import test from 'node:test';
import {observeDiscovery} from '../../packages/vscode-extension/fixtures/native-preview/discovery-counters.mjs';

test('discovery counts actual recollection separately from identity and rejected work', async () => {
  class ServerAnalysis {
    host = {connection: {}};
    publish(_run, _view, accepted) {
      return accepted;
    }
  }

  class SnapshotFactory {
    async build(edge) {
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
    refresh() {}
  }
  class ComponentCollector {
    collectClass() {}
  }
  class Program {
    getResolvedModule() {}
  }
  class API {
    getCurrentLanguageServerSnapshot() {}
  }

  const transfer = observeDiscovery({
    ServerAnalysis,
    SnapshotFactory,
    RegistrationIndex,
    ComponentCollector,
    Program,
    API,
    TimingCollector,
  });
  const snapshots = new SnapshotFactory();
  const client = new TimingCollector();
  const host = new ServerAnalysis();
  const collector = new ComponentCollector();
  const create = (id) => ({
    declarationEvidence: {id},
    members: [{memberName: 'count'}],
  });
  const button = create(1);
  const input = create(2);
  const view = (table) => ({
    byTagName: (name) =>
      ({'x-button': button, 'x-input': input, 'x-table': table})[name],
  });

  const edge = {};
  client.record();
  client.record();
  await snapshots.build(edge);
  new RegistrationIndex().refresh({sourceFiles: [{}, {}]});
  collector.collectClass(button);
  host.publish({}, view(create(3)), 'accepted');

  transfer('/lib.dom.d.ts', 120);
  transfer('/lib.dom.d.ts', 120);
  transfer('/lib.es5.d.ts', 50);
  transfer('/lib.dom.d.ts');
  const first = host.host.connection.discoveryCheckpoint();
  assert.deepEqual(first.sources.library, {
    files: 3,
    bytes: 290,
    distinct: 2,
    duplicates: 1,
    nodes: 1,
  });
  assert.equal(first.indexPasses, 1);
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
  assert.deepEqual(next.sources.library, {
    files: 1,
    bytes: 50,
    distinct: 1,
    duplicates: 0,
    nodes: 0,
  });
  assert.equal(next.indexPasses, 0);
  assert.equal(next.client.sourceFilesFetched, 1);
  assert.equal(next.reusedRecords, 2);
  assert.equal(next.records['x-table'].reused, false);
  assert.equal(next.resolutionChecks, 1);
  assert.equal(next.reusedProjectEdges, 1);
  assert.equal(next.classCollections, 2);
  assert.equal(next.recollections, 2);
  assert.equal(next.publications, 1);
});
