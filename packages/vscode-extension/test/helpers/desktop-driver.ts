import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import type {TestContext} from 'vitest';

export const desktopTest = {timeout: 240_000};
// Two installations, two cold SDKs and a separate reload sequence.
export const installedTest = {timeout: 600_000};

type Driver = {
  script: string;
  cwd?: string;
  args?: readonly string[];
  env?: NodeJS.ProcessEnv;
};

const repository = resolve(import.meta.dirname, '../../../..');
const execute = promisify(execFile);

function signalGroup(group: number, signal: NodeJS.Signals | 0) {
  if (!Number.isSafeInteger(group) || group <= 1) {
    throw new Error('Invalid desktop process group');
  }
  try {
    process.kill(-group, signal);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return false;
    // macOS may still report a group while its last member is exiting.
    // Only ESRCH proves that it is gone.
    if (signal === 0 && code === 'EPERM') return true;
    throw new Error(`Cannot send ${signal} to desktop group ${group}`, {
      cause: error,
    });
  }
}

// A detached child may be reparented before the driver exits. Its inherited
// working directory still identifies this launch. Limit the lookup to the
// private root and its immediate children, never the developer's checkout.
async function workingIn(root: string) {
  // lsof returns 1 for partial matches, including a single live directory.
  const {stdout} = await execute(
    'lsof',
    ['-nP', '-a', '-d', 'cwd', '-t', '+d', root],
    {timeout: 5000}
  ).catch((error: {code: number; stderr: string; stdout: string}) => {
    if (error.code === 1 && !error.stderr) return error;
    throw error;
  });
  return stdout.trim().split('\n').filter(Boolean).map(Number);
}

async function stopDesktop(pid: number, root: string) {
  const groups = new Set([pid]);
  try {
    const descendants = new Set([pid, ...(await workingIn(root))]);
    if (!signalGroup(pid, 0)) {
      groups.delete(pid);
      if (descendants.size === 1) return;
    }
    const {stdout} = await execute('ps', ['-axo', 'pid=,ppid=,pgid='], {
      timeout: 2000,
    });
    const processes = stdout
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/).map(Number));
    let previous: number;
    do {
      previous = descendants.size;
      for (const [child, parent, group] of processes) {
        if (group === pid || descendants.has(parent)) descendants.add(child);
      }
    } while (previous !== descendants.size);
    for (const [child, , group] of processes) {
      if (child === group && descendants.has(child)) groups.add(group);
    }
  } finally {
    await terminate(groups);
  }
}

async function terminate(groups: Set<number>) {
  for (const group of groups) signalGroup(group, 'SIGTERM');
  for (const grace of [1500, 5000]) {
    const end = Date.now() + grace;
    while (Date.now() < end) {
      for (const group of groups) {
        if (!signalGroup(group, 0)) groups.delete(group);
      }
      if (!groups.size) break;
      await delay(50);
    }
    if (!groups.size) break;
    for (const group of groups) signalGroup(group, 'SIGKILL');
  }
  if (groups.size)
    throw new Error(
      'Desktop processes did not exit: ' + [...groups].join(', ')
    );
}

export async function runDriver(
  {script, args = [], env, cwd = repository}: Driver,
  signal: AbortSignal | undefined,
  timeout: number
) {
  signal?.throwIfAborted();
  if (process.platform === 'win32') {
    throw new Error('The pinned VS Code tests require POSIX process groups');
  }
  // Electron's IPC sockets include the profile path and have a short limit.
  const base = process.platform === 'darwin' ? '/tmp' : tmpdir();
  const root = await realpath(await mkdtemp(join(base, 'lit-drv-')));
  const nativePreview =
    env?.NATIVE_PREVIEW_VSIX ?? process.env.NATIVE_PREVIEW_VSIX;
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error('Interrupted ' + script));
  const deadline = setTimeout(() => {
    controller.abort(
      new Error(`Desktop driver ${script} timed out after ${timeout}ms`)
    );
  }, timeout);
  const cancellation = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  let pid: number | undefined;
  try {
    cancellation.throwIfAborted();
    const child = spawn(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx/esm'),
        resolve(cwd, script),
        ...args,
      ],
      {
        cwd: root,
        detached: true,
        stdio: 'inherit',
        env: {
          ...process.env,
          ...env,
          // Keep Vitest's module search paths out of the editor host.
          NODE_PATH: undefined,
          TMPDIR: root,
          LIT_DESKTOP_CWD: cwd,
          LIT_DESKTOP_ROOT: root,
          NATIVE_PREVIEW_VSIX: nativePreview && resolve(cwd, nativePreview),
        },
      }
    );
    pid = child.pid;
    const [code, reason] = await once(child, 'close', {signal: cancellation});
    if (code !== 0)
      throw new Error(`Desktop driver ${script} exited with ${reason ?? code}`);
  } catch (error) {
    cancellation.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(deadline);
    try {
      if (pid) await stopDesktop(pid, root);
      await rm(root, {force: true, recursive: true, maxRetries: 3});
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    }
  }
}

export function runDesktopDriver(context: TestContext, driver: Driver) {
  const running = runDriver(
    driver,
    context.signal,
    context.task.timeout - 30_000
  );
  // Vitest can reject a cancelled test before its async body unwinds. Join it
  // before the test's project cleanup or the suite's archive cleanup runs.
  context.onTestFinished(async () => {
    await Promise.allSettled([running]);
  });
  return running;
}

// In-host integration and the standalone probes have no outer Vitest context.
if (import.meta.main) {
  const [script, ...args] = process.argv.slice(2);
  await runDriver(
    {script, args, cwd: process.cwd()},
    undefined,
    installedTest.timeout
  );
}
