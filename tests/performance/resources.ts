import type {ChildProcess} from 'node:child_process';
import {spawnSync} from 'node:child_process';
import {subscribe} from 'node:diagnostics_channel';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setImmediate as tick, setTimeout as delay} from 'node:timers/promises';

// Loaded only in the instrumented child. Observe its own TS7 process even
// when other editors and analyzers are running on the same machine.
const children = new Set<number>();
const samples: Record<
  string,
  {heapUsed: number; rss: number; nativeRss?: number}
> = {};
let sampledNativeRssBytes: number | null = null;
let spawned = 0;
let canSample = ['darwin', 'linux'].includes(process.platform);

function sampleNative() {
  if (!canSample || children.size !== 1) return;
  const [pid] = children;
  const result = spawnSync('ps', ['-p', String(pid), '-o', 'rss='], {
    encoding: 'utf8',
    timeout: 1000,
  });
  if (result.error) canSample = false;
  const bytes = Number(result.stdout?.trim()) * 1024;
  if (result.status === 0 && bytes > 0) {
    sampledNativeRssBytes = Math.max(sampledNativeRssBytes ?? 0, bytes);
    return bytes;
  }
  return undefined;
}

export async function settled(label: string) {
  const gc = global.gc;
  assert.ok(gc, 'Memory checkpoints require --expose-gc');
  await tick();
  gc();
  await tick();
  gc();
  const nativeRss = sampleNative();
  assert.ok(nativeRss, 'Missing live native child RSS at ' + label);
  const {heapUsed, rss} = process.memoryUsage();
  samples[label] = {heapUsed, rss, nativeRss};
}

export async function disposed() {
  for (let attempt = 0; children.size && attempt < 100; attempt++)
    await delay(20);
  assert.equal(children.size, 0, 'Native client survived disposal');
}

export function checkpoint(label: string) {
  const {heapUsed, rss} = process.memoryUsage();
  samples[label] = {heapUsed, rss};
}

const resourcePath = process.env.LIT_PERF_RESOURCES;
if (resourcePath) {
  checkpoint('start');
  subscribe('child_process', (message) => {
    const {process: child} = message as {process: ChildProcess};
    child.once('spawn', () => {
      if (
        !child.spawnargs.includes('--api') ||
        !child.spawnargs.includes('--async')
      )
        return;
      spawned++;
      const pid = child.pid;
      if (pid === undefined) return;
      children.add(pid);
      child.once('exit', () => children.delete(pid));
    });
  });
  const timer = setInterval(sampleNative, 25);
  timer.unref();
  process.on('exit', () => {
    checkpoint('exit');
    writeFileSync(
      resourcePath,
      JSON.stringify({
        samples,
        hostPeakRssBytes: process.resourceUsage().maxRSS * 1024,
        sampledNativeRssBytes,
        spawned,
        remainingChildren: children.size,
      })
    );
  });
}
