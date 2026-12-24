import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {tmpdir, userInfo} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import type {TestContext} from 'vitest';

export const desktopTest = {timeout: 240_000};
// Two installations, two cold SDKs and a separate reload sequence.
export const installedTest = {timeout: 600_000};
const cleanupTimeout = 30_000;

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

const inspection = {timeout: 2000, killSignal: 'SIGKILL'} as const;

// Query the user's working directories instead of traversing a potentially
// large workspace. An orphan may be anywhere inside the private profile tree.
async function workingIn(root: string) {
  const {stdout} = await execute(
    'lsof',
    ['-nP', '-a', '-u', String(userInfo().uid), '-d', 'cwd', '-F0pn'],
    inspection
  );
  const matches = new Set<number>();
  let pid: number | undefined;
  for (const field of stdout.split('\0')) {
    const value = field.trimStart();
    if (value.startsWith('p')) {
      pid = Number(value.slice(1));
    } else if (
      pid &&
      (value === 'n' + root || value.startsWith('n' + root + '/'))
    ) {
      matches.add(pid);
    }
  }
  return matches;
}

async function collectGroups(groups: Set<number>, root: string) {
  const [directories, snapshot] = await Promise.allSettled([
    workingIn(root),
    execute('ps', ['-axo', 'pid=,ppid=,pgid='], inspection),
  ]);
  if (snapshot.status === 'rejected') throw snapshot.reason;

  const processes = snapshot.value.stdout
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const owner = processes.find(([child]) => child === process.pid)?.[2];
  const descendants =
    directories.status === 'fulfilled' ? directories.value : new Set<number>();
  let previous: number;
  do {
    previous = descendants.size + groups.size;
    for (const [child, parent, group] of processes) {
      if (group <= 1 || group === owner) continue;
      if (
        groups.has(group) ||
        descendants.has(parent) ||
        descendants.has(child)
      ) {
        descendants.add(child);
        // The group can outlive its leader.
        groups.add(group);
      }
    }
  } while (previous !== descendants.size + groups.size);

  // Still collect and stop known descendants if the directory lookup failed.
  if (directories.status === 'rejected') throw directories.reason;
  if (!groups.size && descendants.size) {
    // A process may have appeared after ps took its snapshot.
    throw new Error('The desktop process snapshots disagree');
  }
}

async function stopDesktop(pid: number, root: string) {
  const groups = new Set<number>();
  if (signalGroup(pid, 0)) groups.add(pid);

  // A child can detach during shutdown. Require an empty scan after the last
  // termination and bound all three passes within the test's cleanup reserve.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await collectGroups(groups, root);
      if (!groups.size) return;
    } catch (error) {
      if (attempt === 3) {
        throw new Error('Cannot verify desktop cleanup in ' + root, {
          cause: error,
        });
      }
    } finally {
      await terminate(groups);
    }
  }
  throw new Error('Desktop processes kept starting in ' + root);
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
  const timeout = context.task.timeout - cleanupTimeout;
  if (timeout <= 0) {
    throw new RangeError(
      `Desktop test timeout must exceed ${cleanupTimeout}ms to allow cleanup`
    );
  }
  const running = runDriver(driver, context.signal, timeout);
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
