import {
  realpathSync,
  statSync,
  lstatSync,
  openSync,
  closeSync,
  readSync,
  fstatSync,
  constants,
} from 'node:fs';
import {isAbsolute, relative, resolve, dirname} from 'node:path';
import type {MetadataOptions} from '../contracts.js';

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function inside(root: string, file: string) {
  const path = relative(root, file);
  return path !== '' && !path.startsWith('..') && !isAbsolute(path);
}

export function local(root: string, dir: string, path: string) {
  if (!path || /[\\:%?#\0]/.test(path) || isAbsolute(path)) return;
  const file = resolve(dir, path);
  return inside(root, file) ? file : undefined;
}

export function json(text: string | undefined) {
  if (!text) return;
  try {
    const value: unknown = JSON.parse(text);
    return object(value) ? value : undefined;
  } catch {
    return;
  }
}

type Artifact =
  | {status: 'absent' | 'blocked'; invalidPath?: boolean}
  | {status: 'read'; text: string; file: string};
interface Observation {
  root: string;
  stamp: string;
  result: Artifact;
}

function inspect(
  root: string,
  path: string,
  overlays: ReadonlyMap<string, string>,
  options: MetadataOptions
) {
  if (!inside(root, path)) return;
  try {
    let file: string;
    try {
      file = realpathSync.native(path);
    } catch (error) {
      if (!object(error) || error.code !== 'ENOENT') return;
      if (lstatSync(path, {throwIfNoEntry: false})?.isSymbolicLink()) return;
      const parent = realpathSync.native(dirname(path));
      if (parent !== root && !inside(root, parent)) return;
      file = path;
    }
    if (!inside(root, file)) return;
    if (options.allowRead?.(file) === false) return {stamp: 'denied'};
    const text = overlays.get(file) ?? overlays.get(path);
    if (text !== undefined) return {file, text, stamp: 'overlay:' + text};
    const stat = statSync(file, {bigint: true});
    if (!stat.isFile()) return;
    if (stat.size > 1_048_576n) return {stamp: 'oversize'};
    return {
      file,
      stamp: [file, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join('|'),
    };
  } catch (error) {
    if (object(error) && error.code === 'ENOENT') return {stamp: 'absent'};
    return;
  }
}

// Recheck the opened file and cap the bytes even if a build changes it
// between resolution and reading. A short read cannot prove a valid mapping.
function readLocal(file: string, remaining: number) {
  const fd = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > Math.min(1_048_576, remaining)) return;
    const buffer = Buffer.alloc(stat.size + 1);
    if (readSync(fd, buffer) !== stat.size) return;
    return buffer.toString('utf8', 0, stat.size);
  } finally {
    closeSync(fd);
  }
}

/** Each attempt, including negative resolution, belongs to one consumer lease. */
export class Artifacts {
  readonly observations = new Map<string, Observation>();
  readonly options: MetadataOptions;
  private readonly overlays: ReadonlyMap<string, string>;
  private bytes = 0;
  constructor(options: MetadataOptions, overlays: ReadonlyMap<string, string>) {
    this.options = options;
    this.overlays = new Map(
      [...overlays].filter(([name]) => /\.(?:[cm]?js|json)$/.test(name))
    );
  }
  releaseText() {
    for (const entry of this.observations.values())
      if (entry.result.status === 'read') entry.result.text = '';
  }
  read(root: string, path: string): Artifact {
    const blocked = {status: 'blocked', invalidPath: true} as const;
    const prior = this.observations.get(path);
    if (prior) return prior.root === root ? prior.result : blocked;
    if (this.observations.size >= 512) return blocked;
    const info = inspect(root, path, this.overlays, this.options);
    let result: Artifact = info ? {status: 'blocked'} : blocked;
    if (info?.file && this.bytes < 8_388_608) {
      try {
        const text = info.text ?? readLocal(info.file, 8_388_608 - this.bytes);
        if (text !== undefined) {
          const size = Buffer.byteLength(text);
          this.bytes += size;
          this.options.observe?.('reads', size);
          if (size <= 1_048_576 && this.bytes <= 8_388_608)
            result = {status: 'read', file: info.file, text};
        }
      } catch {
        /* A failed read is never evidence of absence. */
      }
    } else if (info?.stamp === 'absent') result = {status: 'absent'};
    this.observations.set(path, {
      root,
      result,
      stamp: info?.stamp ?? 'blocked',
    });
    return result;
  }
  current(overlays = this.overlays) {
    for (const [path, {root, stamp}] of this.observations) {
      if (
        (inspect(root, path, overlays, this.options)?.stamp ?? 'blocked') !==
        stamp
      )
        return false;
    }
    return true;
  }
  files() {
    return [
      ...new Set(
        [...this.observations].flatMap(([path, {result}]) =>
          result.status === 'read' ? [path, result.file] : [path]
        )
      ),
    ];
  }
}
