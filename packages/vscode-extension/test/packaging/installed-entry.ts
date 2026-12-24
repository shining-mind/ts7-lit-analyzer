import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {installedTest, runDriver} from '../helpers/desktop-driver.js';
import {extensionRoot} from '../helpers/native-preview.js';

/** Give direct VSIX and reload invocations the same owner as the Vitest suite. */
export async function runInstalledCheck(
  verify: (archive: string, signal: AbortSignal) => Promise<void>
) {
  if (!process.env.LIT_DESKTOP_ROOT) {
    const [script, ...args] = process.argv.slice(1);
    return runDriver(
      {script, args, cwd: process.cwd()},
      undefined,
      installedTest.timeout
    );
  }

  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGTERM', cancel);
  try {
    const {name, version} = JSON.parse(
      await readFile(join(extensionRoot, 'package.json'), 'utf8')
    );
    const archive =
      process.argv[2] ?? join(extensionRoot, 'dist', `${name}-${version}.vsix`);
    await verify(
      resolve(process.env.LIT_DESKTOP_CWD ?? process.cwd(), archive),
      controller.signal
    );
  } finally {
    process.off('SIGTERM', cancel);
  }
}
