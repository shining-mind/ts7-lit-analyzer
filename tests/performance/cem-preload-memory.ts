import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {preloadManifest} from '../../packages/vscode-extension/e2e/cem-startup-preload.js';
import {medianAndMad} from './statistics.js';

const directory = resolve(
  import.meta.dirname,
  '../fixtures/reference/node_modules/@material/web'
);
const modes = ['current', 'early', 'css'];
const mode = process.argv[2];

if (mode !== undefined) {
  assert.ok(mode === 'current' || mode === 'early' || mode === 'css');
  const gc = global.gc;
  assert.ok(gc);
  gc();
  gc();
  const before = process.memoryUsage();
  const start = performance.now();
  const candidates =
    mode === 'current' ? undefined : preloadManifest(directory, mode);
  const preloadMs = performance.now() - start;
  const after = process.memoryUsage();
  gc();
  gc();
  const settled = process.memoryUsage();
  assert.ok(Number.isFinite(preloadMs) && preloadMs >= 0);
  if (candidates) {
    assert.equal(candidates.variables.size, 59);
    assert.equal(
      candidates.components.get('md-filled-button')?.has('href'),
      mode === 'early' ? true : undefined
    );
    for (const value of Object.values(candidates.work))
      assert.ok(Number.isSafeInteger(value) && value >= 0);
  }

  console.log(
    JSON.stringify({
      preloadMs: [preloadMs],
      ...(candidates && {
        reads: [candidates.work.reads],
        bytes: [candidates.work.bytes],
        parses: [candidates.work.parses],
      }),
      heapBeforeCollection: [after.heapUsed - before.heapUsed],
      heapRetained: [settled.heapUsed - before.heapUsed],
      rssBeforeCollection: [after.rss - before.rss],
      rssAfterCollection: [settled.rss - before.rss],
      externalRetained: [settled.external - before.external],
      arrayBuffersRetained: [settled.arrayBuffers - before.arrayBuffers],
    })
  );
} else {
  const samples: Record<string, Record<string, number[]>[]> =
    Object.fromEntries(modes.map((item) => [item, []]));
  const script = fileURLToPath(import.meta.url);
  for (let index = 0; index < 12; index++) {
    const order = index % 2 ? modes.toReversed() : modes;
    for (const item of order) {
      const output = execFileSync(
        process.execPath,
        [
          '--expose-gc',
          '--import',
          import.meta.resolve('tsx/esm'),
          script,
          item,
        ],
        {
          encoding: 'utf8',
        }
      );
      samples[item].push(JSON.parse(output));
    }
  }

  console.log(
    JSON.stringify(
      Object.fromEntries(
        modes.map((item) => [
          item,
          Object.fromEntries(
            Object.keys(samples[item][0]).map((metric) => [
              metric,
              medianAndMad(samples[item].map((sample) => sample[metric][0])),
            ])
          ),
        ])
      ),
      null,
      2
    )
  );
}
