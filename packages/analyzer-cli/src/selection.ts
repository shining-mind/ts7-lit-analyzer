import {statSync} from 'node:fs';
import {glob, readdir} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import type {RegistrySession} from '@ts7-lit-analyzer/analyzer-core';

export function findConfig(cwd: string, project?: string): string {
  if (project !== undefined) {
    const path = resolve(cwd, project);
    const config = statSync(path, {throwIfNoEntry: false})?.isDirectory()
      ? join(path, 'tsconfig.json')
      : path;
    if (project && statSync(config, {throwIfNoEntry: false})?.isFile()) {
      return config;
    }
    throw new Error(`Cannot find project configuration: ${config}`);
  }

  for (let directory = cwd; ; directory = dirname(directory)) {
    const config = join(directory, 'tsconfig.json');
    if (statSync(config, {throwIfNoEntry: false})?.isFile()) return config;
    if (directory === dirname(directory)) {
      throw new Error(
        `No tsconfig.json found from ${cwd}. Specify --project <path>.`
      );
    }
  }
}

function isSource(path: string): boolean {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
}

const ignored = new Set(['node_modules', '.git', '.hg', '.svn']);

// Node's **/* glob omits dotfiles even when the project explicitly lists them.
async function collectDirectory(root: string, candidates: Set<string>) {
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop()!;
    const entries = await readdir(directory, {withFileTypes: true});
    for (const entry of entries) {
      if (entry.isDirectory() && !ignored.has(entry.name)) {
        pending.push(join(directory, entry.name));
      } else if (entry.isFile() && isSource(entry.name)) {
        candidates.add(join(directory, entry.name));
      }
    }
  }
}

async function expandInputs(cwd: string, inputs: string[]) {
  const candidates = new Set<string>();
  const explicit = new Set<string>();
  for (const input of inputs.length ? inputs : ['.']) {
    const path = resolve(cwd, input);
    const entry = statSync(path, {throwIfNoEntry: false});
    if (entry?.isDirectory()) {
      await collectDirectory(path, candidates);
      continue;
    }
    if (entry) {
      if (!entry.isFile() || !isSource(path)) {
        throw new Error(
          `Expected a JavaScript or TypeScript source file: ${input}`
        );
      }
      explicit.add(path);
      candidates.add(path);
      continue;
    }

    const matches = glob(input, {
      cwd,
      withFileTypes: true,
      exclude: (file) => ignored.has(file.name),
    });

    let matched = false;
    for await (const file of matches) {
      if (file.isFile() && isSource(file.name)) {
        candidates.add(join(file.parentPath, file.name));
        matched = true;
      }
    }

    if (!matched) {
      throw new Error(`No source files matched: ${input}`);
    }
  }
  return {candidates, explicit};
}

export async function selectFiles(
  cwd: string,
  inputs: string[],
  registry: Pick<RegistrySession, 'validateProjectSourceFile'>
): Promise<string[]> {
  const {candidates, explicit} = await expandInputs(cwd, inputs);
  const files: string[] = [];
  for (const file of [...candidates].sort()) {
    if (await registry.validateProjectSourceFile(file)) {
      files.push(file);
    } else if (explicit.has(file)) {
      throw new Error(`Not a project source file: ${file}`);
    }
  }

  if (!files.length) {
    throw new Error(
      `No eligible project sources in ${inputs.join(', ') || cwd}`
    );
  }
  return files;
}
