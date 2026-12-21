import {parseArgs} from 'node:util';
import {environment, scenarios, trial} from './trials.mjs';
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
const selected = positionals.length ? [...new Set(positionals)] : scenarios;
const runs = 5;
const results = {};
const metadata = {...environment(), runs};

const extra = new Map([
  ['cli', () => cliBenchmark(runs)],
  ['cli-scope', cliScope],
  ['cli-compare', () => compareCli(runs)],
  ['memory', coreMemory],
  ['editor', () => editorBenchmark(runs, metadata.repeats)],
  ['editor-typing', () => editorBenchmark(runs, 10, 'typing')],
  ['editor-discovery', () => editorBenchmark(runs, 1, 'discovery')],
]);
const supported = [...scenarios, ...extra.keys()];
for (const scenario of selected) {
  if (!supported.includes(scenario))
    throw new Error('Choose from ' + supported.join(', '));
}

if (!values.json) console.log(metadata);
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

if (values.json) console.log(JSON.stringify({environment: metadata, results}));
