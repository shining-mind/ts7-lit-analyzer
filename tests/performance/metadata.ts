import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import type {
  CreateSnapshotParams,
  Snapshot as SDKSnapshot,
} from 'typescript/async';
import {fixture} from '../helpers/declaration-metadata.js';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../../packages/analyzer-core/dist/index.js';
import {environment} from './trials.js';

// Observe the TS7 API in this isolated driver, including work invisible to consumer results.
const requireSDK = createRequire(
  new URL('../../packages/analyzer-core/dist/index.js', import.meta.url)
);
const {API, Snapshot}: typeof import('typescript/async') = await import(
  requireSDK.resolve('typescript/async')
);
interface Observation {
  clients: Set<object>;
  counters: {configured: number; consumerBuilds: number; supplementary: number};
  leases: Set<SDKSnapshot>;
  configFileName: string;
}
let active: Observation | undefined;
type Create = (params: CreateSnapshotParams) => Promise<SDKSnapshot>;
function observe<K extends 'createSnapshot' | 'update'>(
  prototype: Record<K, Create>,
  method: K
) {
  const original = prototype[method];
  const wrapped: Create = async function (this: object, params) {
    const snapshot = await original.call(this, params);
    if (active) {
      const {clients, counters, leases, configFileName} = active;
      if (method === 'createSnapshot') clients.add(this);
      for (const path of params?.openProjects ?? []) {
        assert.equal(path, configFileName);
        counters.configured++;
      }
      for (const [index, program] of (
        snapshot.operation.createdPrograms ?? []
      ).entries()) {
        const roots = params.createPrograms?.[index]?.rootFiles;
        assert.ok(roots?.every((path) => typeof path === 'string'));
        assert.ok(program);
        if (roots.length && roots.every((path) => /\.[cm]?js$/.test(path))) {
          leases.add(snapshot);
          counters.supplementary++;
        } else {
          assert.ok(roots.some((path) => path.endsWith('/view.ts')));
          counters.consumerBuilds++;
        }
      }
    }
    return snapshot;
  };
  Object.assign(prototype, {[method]: wrapped});
}
const resourceIndex = process.argv.indexOf('--resources');
const trial = process.argv[2] === '--trial';
const inspect = !trial || resourceIndex !== -1;
if (inspect) {
  observe(API.prototype, 'createSnapshot');
  observe(Snapshot.prototype, 'update');
}
if (!trial) console.log(environment());
if (resourceIndex !== -1) {
  const output = process.argv[resourceIndex + 1];
  assert.ok(output, 'Expected a resource output path');
  process.env.LIT_PERF_RESOURCES = output;
  await import('./resources.js');
}
for (const count of [1, 4]) {
  for (const manifest of [false, true]) {
    if (
      trial &&
      (process.argv[3] !== String(count) ||
        process.argv[4] !== String(manifest))
    )
      continue;
    const root = await mkdtemp(join(tmpdir(), 'lit-work-'));
    try {
      const app = await fixture(root, {count, manifest});
      const configFileName = join(app, 'tsconfig.json');
      const files = JSON.parse(
        await readFile(configFileName, 'utf8')
      ).files.map((file: string) => join(app, file));
      const cursor =
        (await readFile(files[0], 'utf8')).indexOf('appearance=') + 1;
      const counters = {
        reads: 0,
        bytes: 0,
        parses: 0,
        passes: 0,
        configured: 0,
        consumerBuilds: 0,
        supplementary: 0,
      };
      const clients = new Set<object>();
      const leases = new Set<SDKSnapshot>();
      if (inspect) active = {clients, counters, leases, configFileName};
      const start = performance.now();
      const registry = await createRegistrySession({
        mode: 'consumer',
        collectTiming: !!process.env.LIT_PERF_RESOURCES,
        configFileName,
        currentDirectory: app,
        eagerness: 'lazy',
        metadata: inspect
          ? {
              observe(event, bytes = 0) {
                counters[event]++;
                counters.bytes += bytes;
              },
            }
          : {},
      });
      try {
        const session = createTemplateAnalysisSession(registry);
        assert.ok(
          'prepareFile' in session && typeof session.prepareFile === 'function'
        );
        if (inspect) {
          const prepare = session.prepareFile.bind(session);
          session.prepareFile = (...args: unknown[]) => {
            counters.passes++;
            return prepare(...args);
          };
        }
        const results = await session.analyzeFiles(files);
        const cold = performance.now() - start;
        assert.equal(new Set(results.map((r) => r.projectId)).size, 1);
        if (inspect) {
          assert.equal(counters.configured, 1);
          assert.ok(counters.consumerBuilds >= 1);
          const expected = process.argv.includes('--before-recovery') ? 0 : 1;
          assert.equal(counters.supplementary, expected);
          assert.equal(leases.size, expected);
          for (const lease of leases) assert.ok(lease.isDisposed());
        }
        for (const result of results)
          assert.equal(
            result.diagnostics.filter(
              (d) => d.source === 'no-incompatible-type-binding'
            ).length,
            4
          );
        const before = {...counters};
        const view = registry.current();
        const record = view?.byTagName('x-direct');
        assert.ok(record);
        const names = record.declaration.attributes?.map((a) => a.name);
        const warmStart = performance.now();
        for (let i = 0; i < 20; i++)
          for (const file of files) await session.hover(file, cursor);
        const warm = (performance.now() - warmStart) / (20 * count);
        const position =
          (await readFile(files[0], 'utf8')).indexOf(' app>') + 4;
        const providers = performance.now();
        for (let i = 0; i < 20; i++) {
          for (const file of files) {
            await session.hover(file, cursor);
            await session.complete(file, position);
            await session.definition(file, cursor);
          }
        }
        const mixed = (performance.now() - providers) / (20 * count);
        if (inspect) assert.equal(clients.size, 1);
        assert.deepEqual(counters, before);
        const totals = process.env.LIT_PERF_RESOURCES
          ? (await registry.getTimingInfo()).totals
          : undefined;
        assert.equal(registry.current(), view);
        if (inspect) assert.equal(counters.passes, count);
        console.log(
          JSON.stringify({
            count,
            manifest,
            cold,
            warm,
            mixed,
            names,
            counters,
            clients: clients.size,
            released: leases.size,
            totals,
          })
        );
      } finally {
        await registry.dispose();
        active = undefined;
      }
    } finally {
      await rm(root, {force: true, recursive: true});
    }
  }
}
