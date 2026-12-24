import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {test, vi} from 'vitest';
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

test('a detached server cannot outlive an editor that has already exited', async (context) => {
  const {root, write} = createTestProject(context.onTestFinished);
  const script = write(
    'early-exit.mts',
    `
    import {spawn} from 'node:child_process';
    import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
    import {tmpdir} from 'node:os';
    import {join} from 'node:path';
    import {setTimeout as delay} from 'node:timers/promises';
    const profile = join(tmpdir(), 'nested', 'profile');
    const marker = join(import.meta.dirname, 'server');
    if (process.argv[2] === 'server') {
      process.on('SIGTERM', () => {
        writeFileSync(marker + '.closing', String(existsSync(profile)));
        process.exit(0);
      });
      writeFileSync(marker, JSON.stringify({pid:process.pid, profile}));
      setTimeout(() => process.exit(1), 5000);
    } else {
      mkdirSync(profile, {recursive: true});
      spawn(process.execPath, [import.meta.filename, 'server'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      while (!existsSync(marker)) await delay(10);
    }
  `
  );
  await runDesktopDriver(context, {script});
  const {pid, profile} = JSON.parse(readFileSync(join(root, 'server'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), {code: 'ESRCH'});
  assert.equal(readFileSync(join(root, 'server.closing'), 'utf8'), 'true');
  assert.equal(existsSync(profile), false);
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
