import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {compare, print} from './compare.js';
import {isolated, launch, timing} from './hosts.js';
import {environment} from './trials.js';

const root = resolve(import.meta.dirname, '../..');
const launcher = join(root, 'packages/vscode-extension/e2e/cem-startup.ts');
const workloads = ['control', 'material-direct', 'material-barrel'];
const {values} = parseArgs({
  options: {
    pairs: {type: 'string', default: '6'},
    workload: {type: 'string', multiple: true},
    preload: {type: 'string'},
    json: {type: 'boolean'},
  },
});
const pairs = Number(values.pairs);
const preload = values.preload;
if (preload && !['early', 'css'].includes(preload)) {
  throw new Error('--preload must be early or css');
}
const selected = [...new Set(values.workload ?? workloads)];
for (const name of selected) {
  if (!workloads.includes(name)) throw new Error('Unknown workload: ' + name);
}
const metadata = {
  ...environment(),
  pairs,
  base: preload
    ? 'current discovery with CEM'
    : 'current discovery without CEM',
  head: preload ? `${preload} CEM preload` : 'current discovery with CEM',
};
const results: Record<string, ReturnType<typeof compare>> = {};
if (!values.json) console.log(metadata);
for (const name of selected) {
  const result = compare(name, pairs, (side, instrument) =>
    isolated((dir) => {
      const report = join(dir, 'report.json');
      const mode = preload
        ? side === 'base'
          ? 'current'
          : preload
        : side === 'base'
          ? 'without'
          : 'present';
      launch(
        [
          '--import',
          import.meta.resolve('tsx/esm'),
          launcher,
          report,
          name,
          mode,
        ],
        root,
        {
          ...process.env,
          TS_API_TIMING_DIR: instrument ? dir : '',
        }
      );
      const {reports, observations, pid, memory} = JSON.parse(
        readFileSync(report, 'utf8')
      );
      if (!instrument) return reports;
      const client = timing(dir, pid, 'socket');
      return {
        project: observations,
        client,
        memory: {
          firstSettledHeap: memory.firstSettled.heapUsed,
          firstSettledRss: memory.firstSettled.rss,
          afterEditHeap: memory.afterEdit.heapUsed,
          afterEditRss: memory.afterEdit.rss,
          ...(preload && {
            preloadHeapDelta:
              memory.afterPreload.heapUsed - memory.beforePreload.heapUsed,
            preloadRssDelta: memory.afterPreload.rss - memory.beforePreload.rss,
          }),
        },
      };
    })
  );
  results[name] = result;
  if (!values.json) {
    console.log(name);
    print(result);
  }
}
if (values.json) console.log(JSON.stringify({metadata, results}, null, 2));
