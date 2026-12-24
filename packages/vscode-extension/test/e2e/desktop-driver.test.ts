import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {existsSync, readFileSync, symlinkSync} from 'node:fs';
import {delimiter, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {test, type TestContext, vi} from 'vitest';
import {createTestProject} from '../../../../tests/project-builder.js';
import {
  installedTest,
  runDesktopDriver,
  runDriver,
} from '../helpers/desktop-driver.js';

async function waitFor(file: string) {
  const end = Date.now() + 10_000;
  while (!existsSync(file) && Date.now() < end) await delay(20);
  assert.ok(existsSync(file), 'Missing driver marker: ' + file);
}

test(
  'the installed driver can complete two SDK checks and reload beyond the default timeout',
  installedTest,
  async (context) => {
    const {root, write} = createTestProject(context.onTestFinished);
    const script = write(
      'phases.mts',
      `
    import {existsSync, writeFileSync} from 'node:fs';
    import {join} from 'node:path';
    import {setTimeout as delay} from 'node:timers/promises';
    for (const phase of ['bundled', 'workspace', 'reload']) {
      const file = join(import.meta.dirname, phase);
      writeFileSync(file, '');
      while (!existsSync(file + '.done')) await delay(10);
    }
  `
    );
    // Advance only the parent's deadline. The child and the file barriers are real.
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      const running = runDesktopDriver(context, {script});
      for (const [phase, elapsed] of [
        ['bundled', 45000],
        ['workspace', 45000],
        ['reload', 90000],
      ] as const) {
        await waitFor(join(root, phase));
        vi.advanceTimersByTime(elapsed);
        write(phase + '.done', '');
      }
      await running;
    } finally {
      vi.useRealTimers();
    }
  }
);

const nestedServer = join(import.meta.dirname, 'nested-server.ts');

function assertStopped(marker: string) {
  const {pid, profile} = JSON.parse(readFileSync(marker, 'utf8'));
  assert.throws(() => process.kill(pid, 0), {code: 'ESRCH'});
  assert.equal(readFileSync(marker + '.closing', 'utf8'), 'true');
  assert.equal(existsSync(profile), false);
}

test('a detached server cannot outlive an editor that has already exited', async (context) => {
  const {root} = createTestProject(context.onTestFinished);
  await runDesktopDriver(context, {
    script: nestedServer,
    args: [root, 'early-exit'],
  });
  assertStopped(join(root, 'server'));
});

test('Vitest cancellation waits for an orphaned server in a nested profile', async (context) => {
  const {root} = createTestProject(context.onTestFinished);
  const marker = join(root, 'server');
  const controller = new AbortController();
  let finish: Parameters<TestContext['onTestFinished']>[0] | undefined;
  const controlled: TestContext = {
    ...context,
    task: {...context.task, timeout: 40_000},
    signal: controller.signal,
    onTestFinished: (hook) => {
      finish = hook;
    },
  };
  const running = runDesktopDriver(controlled, {
    script: nestedServer,
    args: [root, 'orphan'],
  });
  try {
    await waitFor(marker + '.orphaned');
    await waitFor(marker);
    const editor = Number(readFileSync(marker + '.orphaned', 'utf8'));
    assert.throws(() => process.kill(editor, 0), {code: 'ESRCH'});
    process.kill(JSON.parse(readFileSync(marker, 'utf8')).pid, 0);
    controller.abort(new Error('Vitest cancelled reload'));
    assert.ok(finish);
    await finish(controlled);
    // Inspect the boundary before awaiting the test body itself.
    assertStopped(marker);
    await assert.rejects(running, /Vitest cancelled reload/);
  } finally {
    controller.abort();
    await Promise.allSettled([running]);
  }
});

test('a failed directory lookup still stops the editor and a server detached during shutdown', async (context) => {
  const {root} = createTestProject(context.onTestFinished);
  const marker = join(root, 'server');
  const controller = new AbortController();
  // Only the detached editor can restore the lookup, once it receives SIGTERM.
  symlinkSync('/usr/bin/false', join(root, 'lsof'));
  vi.stubEnv('PATH', root + delimiter + process.env.PATH);
  const running = runDriver(
    {script: nestedServer, args: [root, 'shutdown']},
    controller.signal,
    15000
  );
  try {
    await waitFor(marker + '.ready');
    const editor = Number(readFileSync(marker + '.ready', 'utf8'));
    controller.abort(new Error('Cancelled during shutdown'));
    await assert.rejects(running, /Cancelled during shutdown/);
    assert.throws(() => process.kill(editor, 0), {code: 'ESRCH'});
    assertStopped(marker);
  } finally {
    controller.abort();
    await Promise.allSettled([running]);
    vi.unstubAllEnvs();
  }
});

test('standalone reload stops surviving descendants on failed setup', async (context) => {
  const {root, write} = createTestProject(context.onTestFinished);
  const preload = write(
    'before-reload.mts',
    `
    import {execFile} from 'node:child_process';
    import {promisify} from 'node:util';
    if (process.env.LIT_DESKTOP_ROOT) {
      delete process.env.NODE_OPTIONS;
      await promisify(execFile)(process.execPath, [
        ${JSON.stringify(nestedServer)}, import.meta.dirname, 'early-exit'
      ], {timeout: 5000});
    }
  `
  );
  // Start an independent server in the actual reload owner. The bad archive
  // fails before any editor launches and must still trigger the same cleanup.
  await assert.rejects(
    promisify(execFile)(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx/esm'),
        join(import.meta.dirname, '../../e2e/reload.ts'),
      ],
      {
        cwd: root,
        signal: context.signal,
        timeout: 35000,
        env: {
          ...process.env,
          NODE_OPTIONS: '--import=' + pathToFileURL(preload).href,
          NATIVE_PREVIEW_VSIX: write('invalid.vsix', 'invalid'),
        },
      }
    ),
    /Expected TypeScriptTeam.native-preview/
  );
  assertStopped(join(root, 'server'));
});

test('desktop timeouts must leave room for cleanup', async (context) => {
  for (const timeout of [5000, 30_000]) {
    await assert.rejects(
      async () =>
        runDesktopDriver(
          {...context, task: {...context.task, timeout}},
          {script: 'must-not-start.ts'}
        ),
      /timeout must exceed 30000ms/i
    );
  }
});

for (const reason of ['timeout', 'abort'] as const) {
  test(
    'a stalled close stops the whole desktop tree on ' + reason,
    async (context) => {
      const {root, write} = createTestProject(context.onTestFinished);
      const script = write(
        'stalled.mts',
        `
      import {spawn} from 'node:child_process';
      import {existsSync, writeFileSync} from 'node:fs';
      import {tmpdir} from 'node:os';
      import {join} from 'node:path';
      const profile = tmpdir();
      const log = (name, value) => writeFileSync(join(import.meta.dirname, name), String(value));
      const role = process.argv[2] ?? 'driver';
      if (role !== 'server') {
        spawn(process.execPath, [import.meta.filename, role === 'driver' ? 'editor' : 'server'], {
          detached: role === 'editor',
          stdio: 'inherit',
        });
      }
      process.on('SIGTERM', () => log(role + '.closing', existsSync(profile)));
      log(role, process.pid);
      if (role === 'server') log('ready', profile);
      setTimeout(() => process.exit(1), 20000);
    `
      );
      const cancel = new AbortController();
      const read = (file: string) => readFileSync(join(root, file), 'utf8');
      vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
      try {
        const running = runDriver({script}, cancel.signal, 30000);
        const rejected = assert.rejects(
          running,
          reason === 'timeout' ? /timed out/ : /cancelled/
        );
        await waitFor(join(root, 'ready'));
        if (reason === 'timeout') vi.advanceTimersByTime(30000);
        else cancel.abort(new Error('cancelled'));
        await rejected;
        for (const role of ['driver', 'editor', 'server']) {
          assert.equal(read(role + '.closing'), 'true');
          assert.throws(() => process.kill(Number(read(role)), 0), {
            code: 'ESRCH',
          });
        }
        assert.equal(existsSync(read('ready')), false);
      } finally {
        cancel.abort();
        vi.useRealTimers();
      }
    }
  );
}
