import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
  type ConsumerDiscoveryOptions,
} from '../../packages/analyzer-core/dist/index.js';
import {fixture} from '../helpers/declaration-metadata.js';
import {compare, print} from './study.js';
import {environment} from './trials.js';

type Operation = 'firstCompletion' | 'fullIndex';
type Distribution = 'built' | 'declarations';
type Side = 'base' | 'head';

async function measure(
  app: string,
  operation: Operation,
  runtime: boolean,
  manifest: boolean,
  instrument: boolean
) {
  const file = join(app, 'view.ts');
  const source = await readFile(file, 'utf8');
  const prefix = '<x-direct app';
  const position = source.indexOf(prefix);
  assert.ok(position >= 0);
  const counters = {reads: 0, bytes: 0, parses: 0};
  const lazy = operation === 'firstCompletion';
  const options: ConsumerDiscoveryOptions = {
    mode: 'consumer',
    currentDirectory: app,
    configFileName: join(app, 'tsconfig.json'),
    eagerness: lazy ? 'lazy' : 'eager',
  };
  if (instrument) {
    options.metadata = {
      observe(event, bytes = 0) {
        counters[event]++;
        counters.bytes += bytes;
      },
    };
  }

  const start = performance.now();
  const registry = await createRegistrySession(options);
  try {
    let items;
    if (lazy) {
      const session = createTemplateAnalysisSession(registry);
      items = await session.complete(file, position + prefix.length);
    } else {
      await registry.collect();
    }

    const elapsed = performance.now() - start;
    const expected = runtime || manifest;
    if (lazy) {
      assert.ok(items);
      assert.equal(
        items.filter((item) => item.label === 'appearance').length,
        Number(expected)
      );
    }

    const view = registry.current();
    assert.ok(view);
    for (const tag of ['x-direct', 'x-mixed', 'x-reexport', 'x-documented']) {
      const record = view.byTagName(tag);
      assert.ok(record);
      assert.ok(record.declaration.attributes);
      assert.deepEqual(
        record.declaration.attributes.map((attribute) => attribute.name),
        expected || tag === 'x-documented' ? ['appearance'] : [],
        tag
      );
    }

    const binding = view
      .byTagName('x-direct')
      ?.bindingEvidence?.find(
        (item) =>
          item.memberName === 'variant' &&
          item.name === 'appearance' &&
          item.status === 'confirmed'
      );
    assert.equal(Boolean(binding), expected);
    if (binding) {
      assert.equal(binding.source, runtime ? 'implementation' : 'manifest');
    }

    if (instrument) {
      return {
        [operation]: {...counters, confirmedAlias: Number(Boolean(binding))},
      };
    }

    return {[operation]: [elapsed]};
  } finally {
    await registry.dispose();
  }
}

async function trial(
  operation: Operation,
  distribution: Distribution,
  side: Side,
  mode: 'counters' | 'timing'
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'lit-cem-')));
  try {
    const runtime = distribution === 'built';
    const manifest = side === 'head';
    const app = await fixture(root, {runtime, manifest});
    return await measure(
      app,
      operation,
      runtime,
      manifest,
      mode === 'counters'
    );
  } finally {
    await rm(root, {recursive: true, force: true});
  }
}

function main() {
  const {values} = parseArgs({
    options: {pairs: {type: 'string', default: '6'}, json: {type: 'boolean'}},
  });
  const pairs = Number(values.pairs);
  const metadata = {
    ...environment(),
    pairs,
    base: 'without CEM',
    head: 'with CEM',
  };
  if (!values.json) {
    console.log(metadata);
  }

  const results: Record<string, ReturnType<typeof compare>> = {};
  for (const distribution of ['built', 'declarations'] as const) {
    for (const operation of ['firstCompletion', 'fullIndex'] as const) {
      const name = `${distribution}.${operation}`;
      const result = compare(name, pairs, (side: Side, counters: boolean) => {
        const output = execFileSync(
          process.execPath,
          [
            '--import',
            import.meta.resolve('tsx/esm'),
            import.meta.filename,
            '--trial',
            operation,
            distribution,
            side,
            counters ? 'counters' : 'timing',
          ],
          {encoding: 'utf8'}
        );
        return JSON.parse(output);
      });

      const counters = result.counters as Partial<
        Record<Side, Record<string, Record<string, number | null>>>
      >;
      const before = counters.base?.[operation];
      const after = counters.head?.[operation];
      assert.ok(before && after);
      for (const item of [before, after]) {
        for (const field of ['reads', 'parses']) {
          const value = item[field];
          assert.ok(
            value !== null && Number.isSafeInteger(value) && value >= 0
          );
        }
      }
      results[name] = result;
      if (!values.json) {
        console.log(name);
        print(result);
      }
    }
  }

  if (values.json) {
    console.log(JSON.stringify({environment: metadata, results}));
  }
}

if (process.argv[2] === '--trial') {
  const [, , , operation, distribution, side, mode] = process.argv;
  assert.ok(operation === 'firstCompletion' || operation === 'fullIndex');
  assert.ok(distribution === 'built' || distribution === 'declarations');
  assert.ok(side === 'base' || side === 'head');
  assert.ok(mode === 'counters' || mode === 'timing');
  console.log(JSON.stringify(await trial(operation, distribution, side, mode)));
} else {
  main();
}
