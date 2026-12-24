import assert from 'node:assert/strict';
import {readFileSync, realpathSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {consumers, prepareWorkspace, sizes} from './batch-fixture.js';
import {instrument, isolated, launch, resources, timing} from './hosts.js';
import {summarize} from './statistics.js';

const [, , hostArgument, arm] = process.argv;
assert.ok(hostArgument === 'cli' || hostArgument === 'editor');
const host: 'cli' | 'editor' = hostArgument;
assert.ok(arm === 'sequential' || arm === 'batch');
assert.ok(!process.env.TS_API_TIMING_DIR && !process.env.LIT_PERF_RESOURCES);
const root = resolve(import.meta.dirname, '../..');
const preload = new URL('./resources.ts', import.meta.url);

function cli(
  dir: string,
  workspace: string,
  size: number,
  mode: 'time' | 'counters' | 'memory'
) {
  const args = [
    '--import',
    import.meta.resolve('tsx/esm'),
    join(import.meta.dirname, 'batch-cli.ts'),
    arm,
    String(size),
    mode,
  ];
  const memory = mode === 'memory';
  if (memory) args.unshift('--import', preload.href);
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
    [
      '--import',
      import.meta.resolve('tsx/esm'),
      driver,
      workspace,
      arm,
      String(size),
      report,
    ],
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

function trial(size: number, mode: 'time' | 'counters' | 'memory') {
  return isolated((dir: string) => {
    const workspace = join(realpathSync(dir), 'workspace');
    prepareWorkspace(workspace, host);
    return host === 'cli'
      ? cli(dir, workspace, size, mode)
      : editor(dir, workspace, size, mode);
  });
}

for (const size of sizes[host]) {
  const samples = Array.from({length: 5}, () => trial(size, 'time'));
  const work = trial(size, 'counters');
  const memory = host === 'cli' ? trial(size, 'memory') : undefined;
  console.log(
    JSON.stringify(
      {host, arm, size, timings: summarize(samples), work, memory},
      null,
      2
    )
  );
}
