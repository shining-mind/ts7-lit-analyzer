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
export function createTemporaryProject() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ts7-project-')));
  function dispose() {
    rmSync(root, {recursive: true, force: true, maxRetries: 3});
  }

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

  return {root, write, dispose};
}

/** Registers a disposable project with the owning Vitest test. */
export function createTestProject(
  onTestFinished: TestContext['onTestFinished']
) {
  const project = createTemporaryProject();
  onTestFinished(project.dispose);
  return project;
}

/** Keeps a project alive for a standalone operation and always disposes it. */
export async function withTemporaryProject<T>(
  run: (project: ReturnType<typeof createTemporaryProject>) => Promise<T>
): Promise<T> {
  const project = createTemporaryProject();
  try {
    return await run(project);
  } finally {
    project.dispose();
  }
}
