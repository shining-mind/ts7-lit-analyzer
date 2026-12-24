import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const [markers, scenario, role = 'driver'] = process.argv.slice(2);
const profile = join(tmpdir(), 'nested', 'profile');
const marker = join(markers, 'server');
const orphan = scenario === 'orphan';
const launch = (child: string, detached: boolean, cwd: string) =>
  spawn(process.execPath, [import.meta.filename, markers, scenario, child], {
    cwd,
    detached,
    stdio: 'ignore',
  });

// A failed regression must not leave the simulated processes running.
setTimeout(() => process.exit(1), 15000);
if (role === 'driver') {
  mkdirSync(profile, {recursive: true});
  if (scenario === 'early-exit') {
    launch('server', true, tmpdir()).unref();
    while (!existsSync(marker)) await delay(10);
    process.exit(0);
  }

  // During a failed directory lookup, only the parent link identifies the editor.
  const editor = launch('editor', true, markers);
  if (orphan) {
    await once(editor, 'exit');
    writeFileSync(marker + '.orphaned', String(editor.pid));
  }
} else if (role === 'editor') {
  if (orphan) {
    launch('server', false, profile).unref();
    process.exit(0);
  }
  process.once('SIGTERM', async () => {
    unlinkSync(join(markers, 'lsof'));
    launch('server', true, profile).unref();
    while (!existsSync(marker)) await delay(10);
    process.exit(0);
  });
  writeFileSync(marker + '.ready', String(process.pid));
} else {
  process.on('SIGTERM', () => {
    writeFileSync(marker + '.closing', String(existsSync(profile)));
    if (!orphan) process.exit(0);
    setInterval(() => {
      if (!existsSync(profile)) writeFileSync(marker + '.closing', 'false');
    }, 10);
  });
  writeFileSync(marker, JSON.stringify({pid: process.pid, profile}));
}
