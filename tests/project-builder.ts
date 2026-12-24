import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import type {TestContext} from 'vitest';

/** Creates a disposable directory and writes literal project files within it. */
export function createTestProject(
  onTestFinished: TestContext['onTestFinished']
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ts7-project-')));
  onTestFinished(() => rmSync(root, {recursive: true, force: true}));

  function write(path: string, contents: string) {
    const target = resolve(root, path);
    const fromRoot = relative(root, target);
    if (
      isAbsolute(path) ||
      isAbsolute(fromRoot) ||
      fromRoot === '' ||
      fromRoot === '..' ||
      fromRoot.startsWith(`..${sep}`)
    ) {
      throw new Error(`Project path must be inside the project: ${path}`);
    }

    const parts = fromRoot.split(sep);
    let current = root;
    for (const part of parts) {
      current = join(current, part);
      if (lstatSync(current, {throwIfNoEntry: false})?.isSymbolicLink()) {
        throw new Error(`Project path contains a symbolic link: ${path}`);
      }
    }

    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, contents);
    return target;
  }

  return {root, write};
}
