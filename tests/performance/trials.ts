import {execFileSync} from 'node:child_process';
import type {Sample, Counters} from './statistics.js';
import {cpus} from 'node:os';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

export const scenarios = [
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
const trialPath = fileURLToPath(new URL('./trial.ts', import.meta.url));
const repeats = 20;
const largeEditRepeats = 4;

export function trial(
  scenario: string,
  collectTiming: false,
  index?: number,
  path?: string
): Sample;
export function trial(
  scenario: string,
  collectTiming: true,
  index?: number,
  path?: string
): Counters;
export function trial(
  scenario: string,
  collectTiming: boolean,
  index?: number,
  path?: string
): Sample | Counters;
export function trial(
  scenario: string,
  collectTiming: boolean,
  index = 0,
  path = trialPath
): Sample | Counters {
  const count = ['large-edit', 'large-member'].includes(scenario)
    ? largeEditRepeats
    : repeats;
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx/esm'),
        path,
        scenario,
        collectTiming ? 'counters' : String(count),
        String(index),
      ],
      {encoding: 'utf8'}
    )
  );
}

export function environment() {
  if (process.env.TS_API_TIMING_DIR || process.env.LIT_PERF_RESOURCES) {
    throw new Error(
      'Clear TS_API_TIMING_DIR and LIT_PERF_RESOURCES before benchmarking'
    );
  }

  return {
    revision: execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim(),
    dirty: Boolean(
      execFileSync('git', ['status', '--porcelain'], {encoding: 'utf8'}).trim()
    ),
    typescript: JSON.parse(
      readFileSync('node_modules/typescript/package.json', 'utf8')
    ).version as string,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model,
    repeats,
    largeEditRepeats,
  };
}
