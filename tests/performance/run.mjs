import {execFileSync} from 'node:child_process';
import {cpus} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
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

const results = {};
const environment = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: cpus()[0]?.model,
  runs,
  repeats,
  largeEditRepeats,
};

for (const scenario of selected) {
  if (!scenarios.includes(scenario))
    throw new Error('Choose from ' + scenarios.join(', '));
}

if (!values.json) console.log(environment);
for (const scenario of selected) {
  if (!values.json) console.log(scenario);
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
