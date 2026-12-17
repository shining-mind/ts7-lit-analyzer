import type {ServerProjectInputs} from '@ts7-lit-analyzer/analyzer-core/server';
import {realpathSync, statSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, normalize, sep} from 'node:path';
import type {ProjectRuntime} from './project-runtime.js';

// Case-only aliases can lead to extra checks, never to an exclusion.
export function pathKey(file: string): string {
  return normalize(file).toLowerCase();
}

interface SourceIndex {
  names: Map<string, string>;
  aliases?: Map<string, string>;
}
const indexed = new WeakMap<ServerProjectInputs, SourceIndex>();

function physical(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** Resolve directory links once per program. An incoming file can itself
 * be a symlink, including a tab opened through a different workspace path. */
export function sourceName(
  inputs: ServerProjectInputs,
  file: string
): string | undefined {
  let index = indexed.get(inputs);
  if (!index) {
    const names = new Map<string, string>();
    for (const name of [...inputs.sources, ...inputs.roots]) {
      names.set(pathKey(name), name);
    }
    index = {names};
    indexed.set(inputs, index);
  }

  const key = pathKey(file);
  const direct = index.names.get(key);
  if (direct) {
    return direct;
  }
  if (!index.aliases) {
    index.aliases = new Map();
    const directories = new Map<string, string>();
    for (const name of index.names.values()) {
      const dir = dirname(name);
      const resolved = directories.get(dir) ?? physical(dir);
      directories.set(dir, resolved);
      if (resolved !== dir) {
        index.aliases.set(pathKey(join(resolved, basename(name))), name);
      }
    }
  }

  const resolved = pathKey(physical(file));
  return (
    index.aliases.get(key) ??
    index.names.get(resolved) ??
    index.aliases.get(resolved)
  );
}

export function includesSource(
  inputs: ServerProjectInputs,
  file: string
): boolean {
  return sourceName(inputs, file) !== undefined;
}

export function mayContribute(
  inputs: ServerProjectInputs | undefined,
  file: string
): boolean {
  if (
    !inputs?.configFileName ||
    !isAbsolute(file) ||
    !inputs.sources.length ||
    includesSource(inputs, file)
  ) {
    return true;
  }

  const key = pathKey(file);
  if (
    inputs.metadataFiles?.some((name) => pathKey(name) === key) ||
    key === pathKey(inputs.configFileName) ||
    inputs.extendedConfigs.some((name) => pathKey(name) === key)
  ) {
    return true;
  }

  return inputs.references.some((ref) => {
    if (!isAbsolute(ref)) {
      return true;
    }
    const dir = pathKey(ref.endsWith('.json') ? dirname(ref) : ref);
    return key === dir || key.startsWith(dir + sep);
  });
}

export function affected(runtime: ProjectRuntime, file: string): boolean {
  if (
    runtime.structuralChange ||
    (runtime.candidateInputs && mayContribute(runtime.candidateInputs, file))
  )
    return true;
  return mayContribute(runtime.serverProject?.inputs(), file);
}

/** A save notification can arrive after the tab has closed and its
 * restored text has already passed synchronization. Never use metadata
 * in place of text validation on a new acquisition. */
export function diskVersion(file: string): string | undefined {
  try {
    const info = statSync(file, {bigint: true, throwIfNoEntry: false});
    if (info) {
      return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(
        '/'
      );
    }
  } catch {
    // A failed stat cannot prove a duplicate. Let the read report the error.
  }
  return undefined;
}
