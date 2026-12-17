import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {
  createRegistrySession,
  createTemplateAnalysisSession,
} from '../../packages/analyzer-core/dist/index.js';
import {fixture} from '../fixtures/declaration-metadata.mjs';
import {compare, print} from './compare.mjs';
import {environment} from './trials.mjs';

async function measure(app, operation, runtime, manifest, instrument) {
  const file = join(app, 'view.ts');
  const source = await readFile(file, 'utf8');
  const prefix = '<x-direct app';
  const position = source.indexOf(prefix);
  assert.ok(position >= 0);
  const counters = {reads: 0, bytes: 0, parses: 0};
  const lazy = operation === 'firstCompletion';
  const options = {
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
      assert.equal(
        items.filter((item) => item.label === 'appearance').length,
        Number(expected)
      );
    }

    const view = registry.current();
    for (const tag of ['x-direct', 'x-mixed', 'x-reexport', 'x-documented']) {
      const record = view.byTagName(tag);
      assert.deepEqual(
        record.declaration.attributes.map((attribute) => attribute.name),
        expected || tag === 'x-documented' ? ['appearance'] : [],
        tag
      );
    }

    const binding = view
      .byTagName('x-direct')
      .bindingEvidence?.find(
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

async function trial(operation, distribution, side, mode) {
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

  const results = {};
  for (const distribution of ['built', 'declarations']) {
    for (const operation of ['firstCompletion', 'fullIndex']) {
      const name = `${distribution}.${operation}`;
      const result = compare(name, pairs, (side, counters) => {
        const output = execFileSync(
          process.execPath,
          [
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

      const before = result.counters.base[operation];
      const after = result.counters.head[operation];
      assert.equal(after.reads, before.reads + 1);
      assert.equal(after.parses, before.parses + 1);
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
  console.log(JSON.stringify(await trial(...process.argv.slice(3))));
} else {
  main();
}
