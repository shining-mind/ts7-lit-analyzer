import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
export function json<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

type TimingTotals = {
  requestCount: number;
  bytesSent: number;
  bytesReceived: number;
  sourceFilesFetched: number;
  nodesMaterialized: number;
  roundTripMs: number;
  serverTimeMs: number;
  transportOverheadMs: number;
};
type TimingDump = {
  pid: number;
  transport: string;
  timing: {enabled: boolean; totals?: TimingTotals};
  serverTiming?: {enabled: boolean};
  serverTimingError?: string;
};
export type MemoryReport = {spawned: number; remainingChildren: number};
export function summarizeTiming(
  dumps: TimingDump[],
  pid: number,
  transport: string
) {
  const matches = dumps.filter(
    (item) => item.pid === pid && item.transport === transport
  );
  assert.equal(matches.length, 1, 'Expected one TS7 client for this trial');
  const [dump] = matches;
  assert.equal(dump.timing.enabled, true);
  assert.ok(dump.timing.totals);
  const {
    requestCount,
    bytesSent,
    bytesReceived,
    sourceFilesFetched,
    nodesMaterialized,
    roundTripMs,
    serverTimeMs,
    transportOverheadMs,
  } = dump.timing.totals;
  assert.ok(requestCount > 0 && bytesSent > 0 && bytesReceived > 0);
  const hasServer =
    dump.serverTiming?.enabled === true && !dump.serverTimingError;
  return {
    requestCount,
    bytesSent,
    bytesReceived,
    sourceFilesFetched,
    nodesMaterialized,
    roundTripMs,
    serverTimeMs: hasServer ? serverTimeMs : null,
    transportOverheadMs: hasServer ? transportOverheadMs : null,
  };
}

export function timing(dir: string, pid: number, transport: string) {
  return summarizeTiming(
    readdirSync(dir)
      .filter((name) => name.startsWith('timing-') && name.endsWith('.json'))
      .map((name) => json<TimingDump>(join(dir, name))),
    pid,
    transport
  );
}

export function isolated<T>(action: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'lit-perf-'));
  try {
    return action(dir);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

export function launch(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  expected = 0
) {
  const options = {
    cwd,
    env,
    encoding: 'utf8' as const,
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  };
  const start = performance.now();
  const result = spawnSync(process.execPath, args, options);
  const elapsed = performance.now() - start;
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    expected,
    (result.stdout + result.stderr).slice(-3000)
  );
  return {elapsed, result};
}

// Set up tsx before loading the TypeScript probe. Reversing these imports
// initializes Node's type stripper as well, inflating the measured host RSS.
export function driverImports(observeMemory = false) {
  const args = ['--import', import.meta.resolve('tsx/esm')];
  if (observeMemory) {
    args.push('--import', new URL('./resources.ts', import.meta.url).href);
  }
  return args;
}

export function resources(dir: string) {
  const memory = json<MemoryReport>(join(dir, 'memory.json'));
  assert.ok(memory.spawned > 0, 'Missing TS7 child process');
  assert.equal(memory.remainingChildren, 0, 'Native client outlived its owner');
  return memory;
}

export function instrument(dir: string) {
  return {...process.env, LIT_PERF_RESOURCES: join(dir, 'memory.json')};
}
