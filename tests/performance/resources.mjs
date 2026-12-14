import {spawnSync} from 'node:child_process';
import {subscribe} from 'node:diagnostics_channel';
import {writeFileSync} from 'node:fs';

// Loaded only in the instrumented child. Observe its own TS7 process even
// when other editors and analyzers are running on the same machine.
const children = new Set();
const samples = {};
let sampledNativeRssBytes = null;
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
  if (result.status === 0 && bytes > 0)
    sampledNativeRssBytes = Math.max(sampledNativeRssBytes ?? 0, bytes);
}

export function checkpoint(label) {
  const {heapUsed, rss} = process.memoryUsage();
  samples[label] = {heapUsed, rss};
}

if (process.env.LIT_PERF_RESOURCES) {
  checkpoint('start');
  subscribe('child_process', ({process: child}) => {
    child.once('spawn', () => {
      if (
        !child.spawnargs.includes('--api') ||
        !child.spawnargs.includes('--async')
      )
        return;
      spawned++;
      children.add(child.pid);
      child.once('exit', () => children.delete(child.pid));
    });
  });
  const timer = setInterval(sampleNative, 25);
  timer.unref();
  process.on('exit', () => {
    checkpoint('exit');
    writeFileSync(
      process.env.LIT_PERF_RESOURCES,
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
