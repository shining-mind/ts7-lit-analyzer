import {scales} from './reporting/growth.js';
import assert from 'node:assert/strict';
import {readFileSync, realpathSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {consumers, prepareWorkspace, sizes} from './batch-fixture.js';
import {
  driverImports,
  instrument,
  isolated,
  launch,
  resources,
  timing,
} from './hosts.js';
import {summarize, type Sample} from './statistics.js';
import {controls} from './scenarios/controls.js';
import type {Scenario, Observations} from './types.js';

type Host = keyof typeof sizes;
type Arm = 'sequential' | 'batch';
const root = resolve(import.meta.dirname, '../..');

function cli(
  arm: Arm,
  dir: string,
  workspace: string,
  size: number,
  mode: 'time' | 'counters' | 'memory'
) {
  const args = [
    ...driverImports(mode === 'memory'),
    join(import.meta.dirname, 'batch-cli.ts'),
    arm,
    String(size),
    mode,
  ];
  const memory = mode === 'memory';
  const {result} = launch(
    args,
    workspace,
    memory ? instrument(dir) : process.env
  );
  const {samples, work, output} = JSON.parse(result.stdout);
  if (memory) return resources(dir);
  if (mode === 'counters') return work;

  // Also exercise the actual binary from this checkout, regardless of API arm.
  const files = consumers('cli')
    .slice(0, size)
    .map(({name}) => name);
  const command = launch(
    [
      join(root, 'packages/analyzer-cli/dist/bin.js'),
      '--format',
      'list',
      '--no-color',
      ...files,
    ],
    workspace,
    process.env,
    1
  );
  assert.equal(command.result.stderr, '');
  assert.equal(command.result.stdout.trimEnd(), output);
  return {...samples, checkoutBinary: [command.elapsed]};
}

function editor(
  arm: Arm,
  dir: string,
  workspace: string,
  size: number,
  mode: 'time' | 'counters' | 'memory'
) {
  const report = join(dir, 'report.json');
  const driver = join(root, 'tests/performance/editor/batch-run.ts');
  const env =
    mode === 'counters'
      ? {...process.env, TS_API_TIMING_DIR: dir}
      : process.env;
  launch(
    [...driverImports(), driver, workspace, arm, String(size), report],
    root,
    env
  );
  const {samples, pid, work, hostPeakRssBytes} = JSON.parse(
    readFileSync(report, 'utf8')
  );
  if (mode === 'counters')
    return {...work, client: timing(dir, pid, 'socket'), hostPeakRssBytes};
  return samples;
}

function control(host: Host, arm: Arm, size: number) {
  function trial(mode: 'time'): Sample;
  function trial(mode: 'counters' | 'memory'): Observations;
  function trial(mode: 'time' | 'counters' | 'memory') {
    return isolated((dir) => {
      const workspace = join(realpathSync(dir), 'workspace');
      prepareWorkspace(workspace, host);
      return host === 'cli'
        ? cli(arm, dir, workspace, size, mode)
        : editor(arm, dir, workspace, size, mode);
    });
  }

  return {
    label: size + '-files',
    sample: () => trial('time'),
    observe: () => ({
      work: trial('counters'),
      ...(host === 'cli' ? {memory: trial('memory')} : {}),
    }),
  };
}

export function batchScenario(host: Host): Scenario {
  return {
    name: host + '-batch',
    sizes: scales(
      '1-files',
      sizes[host][1] + '-files',
      sizes[host][1],
      host === 'cli'
        ? ['coldTotal', 'first', 'warm', 'checkoutBinary']
        : ['initial', 'edited']
    ),
    product: host,
    workload:
      host === 'cli'
        ? 'One and 16 selected files through the batch API and CLI binary'
        : 'One and four open files through the server session in VS Code',
    ...controls(sizes[host].map((size) => control(host, 'batch', size))),
  };
}

if (import.meta.main) {
  const [, , host, arm] = process.argv;
  assert.ok(host === 'cli' || host === 'editor');
  assert.ok(arm === 'sequential' || arm === 'batch');
  assert.ok(!process.env.TS_API_TIMING_DIR && !process.env.LIT_PERF_RESOURCES);
  for (const size of sizes[host]) {
    const variant = control(host, arm, size);
    const samples = Array.from({length: 5}, variant.sample);
    console.log(
      JSON.stringify(
        {host, arm, size, timings: summarize(samples), ...variant.observe()},
        null,
        2
      )
    );
  }
}
