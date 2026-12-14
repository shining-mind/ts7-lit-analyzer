import {execFileSync} from 'node:child_process';
import {cpus} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {readFileSync} from 'node:fs';
import {
  cliBenchmark,
  cliScope,
  compareCli,
  coreMemory,
  editorBenchmark,
} from './hosts.mjs';
import {summarize} from './statistics.mjs';

const {values, positionals} = parseArgs({
  allowPositionals: true,
  options: {json: {type: 'boolean'}},
});
const scenarios = [
  'template',
  'edit',
  'eager',
  'checker',
  'lazy',
  'large',
  'large-edit',
  'large-member',
  'parser',
];
const selected = positionals.length ? [...new Set(positionals)] : scenarios;
const trialPath = fileURLToPath(new URL('./trial.mjs', import.meta.url));
const runs = 5;
const repeats = 20;
const largeEditRepeats = 4;

function trial(scenario, collectTiming, index = 0) {
  const count = ['large-edit', 'large-member'].includes(scenario)
    ? largeEditRepeats
    : repeats;
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        trialPath,
        scenario,
        collectTiming ? 'counters' : String(count),
        String(index),
      ],
      {encoding: 'utf8'}
    )
  );
}

if (process.env.TS_API_TIMING_DIR || process.env.LIT_PERF_RESOURCES)
  throw new Error(
    'Clear TS_API_TIMING_DIR and LIT_PERF_RESOURCES before benchmarking'
  );
const results = {};
const environment = {
  revision: execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  dirty: Boolean(
    execFileSync('git', ['status', '--porcelain'], {encoding: 'utf8'}).trim()
  ),
  typescript: JSON.parse(
    readFileSync('node_modules/typescript/package.json', 'utf8')
  ).version,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: cpus()[0]?.model,
  runs,
  repeats,
  largeEditRepeats,
};

const extra = new Map([
  ['cli', () => cliBenchmark(runs)],
  ['cli-scope', cliScope],
  ['cli-compare', () => compareCli(runs)],
  ['memory', coreMemory],
  ['editor', () => editorBenchmark(runs, repeats)],
]);
const supported = [...scenarios, ...extra.keys()];
for (const scenario of selected) {
  if (!supported.includes(scenario))
    throw new Error('Choose from ' + supported.join(', '));
}

if (!values.json) console.log(environment);
for (const scenario of selected) {
  if (!values.json) console.log(scenario);
  const measure = extra.get(scenario);
  if (measure) {
    results[scenario] = measure();
    if (!values.json) {
      const {summary, observations} = results[scenario];
      if (summary) console.table(summary);
      console.dir(observations ?? results[scenario], {depth: null});
    }
    continue;
  }
  const samples = Array.from({length: runs}, (_, index) =>
    trial(scenario, false, index)
  );
  const counters = scenario === 'parser' ? {} : trial(scenario, true);
  const summary = summarize(samples);
  results[scenario] = {summary, counters, samples};

  if (!values.json) {
    console.table(
      Object.entries(summary).map(([operation, stats]) => ({
        operation,
        ...Object.fromEntries(
          Object.entries(stats).map(([key, v]) => [key, +v.toFixed(4)])
        ),
        ...counters[operation],
      }))
    );
  }
}

if (values.json) console.log(JSON.stringify({environment, results}));
