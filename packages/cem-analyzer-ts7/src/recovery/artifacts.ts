import {countWork} from '../work.js';
import {
  realpathSync,
  statSync,
  lstatSync,
  openSync,
  closeSync,
  readSync,
  fstatSync,
  constants,
  type BigIntStats,
} from 'node:fs';
import {open} from 'node:fs/promises';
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
type ArtifactKind = 'supplement' | 'manifest' | 'startupManifest';
interface ArtifactRead {
  stamp: string;
  savedStamp?: string;
  result: Artifact;
}
interface Observation {
  root: string;
  supplement?: ArtifactRead;
  manifest?: ArtifactRead;
  startupManifest?: ArtifactRead;
}

const artifactKinds: readonly ArtifactKind[] = [
  'supplement',
  'manifest',
  'startupManifest',
];
const maxSupplementFileBytes = 1_048_576;
const maxSupplementBytes = 8_388_608;
const maxManifestFileBytes = 32 * 1024 * 1024;
const maxManifestBytes = 128 * 1024 * 1024;

/** One budget for all manifest reads in a recovery or editor preload lease. */
export class ManifestReadBudget {
  private remaining = maxManifestBytes;

  limit() {
    return Math.min(maxManifestFileBytes, this.remaining);
  }

  charge(bytes: number) {
    if (bytes > this.limit()) return false;
    this.remaining -= bytes;
    return true;
  }
}

function metadataPath(file: string) {
  return /\.(?:[cm]?js|json)$/.test(file);
}

function overlayTarget(name: string) {
  try {
    countWork('physicalChecks');
    return realpathSync.native(name);
  } catch {
    return name;
  }
}

/** Keep only supplemental documents on the discovery state. */
export function metadataDocuments(overlays?: ReadonlyMap<string, string>) {
  const documents = new Map<string, string>();
  if (overlays) {
    for (const [name, text] of overlays)
      if (metadataPath(name)) documents.set(name, text);
  }
  return documents;
}

// Editor documents may use a different package link than the consumer.
// Resolve only supplemental inputs and never use an overlay to select a
// file. The permitted package and artifact are established by inspect.
class ArtifactOverlays {
  readonly documents: ReadonlyMap<string, string>;
  private targets?: Map<string, {text: string | null; aliases: string[]}>;

  constructor(overlays: ReadonlyMap<string, string>) {
    this.documents = metadataDocuments(overlays);
  }

  get(file: string) {
    if (!this.documents.size) return;
    if (!this.targets) {
      this.targets = new Map();
      for (const [name, text] of this.documents) {
        const target = overlayTarget(name);
        const previous = this.targets.get(target);
        if (!previous) this.targets.set(target, {text, aliases: [name]});
        else {
          previous.aliases.push(name);
          if (previous.text !== text) previous.text = null;
        }
      }
    }
    return this.targets.get(file);
  }
}

function inspect(
  root: string,
  path: string,
  overlays: ArtifactOverlays,
  options: MetadataOptions,
  kind: ArtifactKind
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
    const input = overlays.get(file);
    if (input) {
      const {aliases, text} = input;
      const identity = JSON.stringify([file, aliases]);
      if (text === null)
        return {stamp: 'conflicting-overlays:' + identity, aliases};
      return {file, text, aliases, stamp: 'overlay:' + identity + text};
    }
    const stat = statSync(file, {bigint: true});
    if (!stat.isFile()) return;
    if (kind === 'supplement' && stat.size > maxSupplementFileBytes)
      return {stamp: 'oversize'};
    return {
      file,
      stamp: diskStamp(file, stat),
    };
  } catch (error) {
    if (object(error) && error.code === 'ENOENT') return {stamp: 'absent'};
    return;
  }
}

function diskStamp(file: string, stat: BigIntStats) {
  return [file, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join('|');
}

function savedStamp(file: string) {
  try {
    const stat = statSync(file, {bigint: true});
    return stat.isFile() ? diskStamp(file, stat) : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

// Recheck the opened file after path resolution. Reading one extra byte
// rules out both truncated and expanded files while a build replaces them.
function readLocal(file: string, limit: number, verifyRevision: boolean) {
  const fd = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const stat = fstatSync(fd, {bigint: true});
    if (!stat.isFile() || stat.size > limit) return;
    const size = Number(stat.size);
    const buffer = Buffer.alloc(size + 1);
    if (
      readSync(fd, buffer) !== size ||
      (verifyRevision &&
        diskStamp(file, fstatSync(fd, {bigint: true})) !==
          diskStamp(file, stat))
    )
      return;
    return {text: buffer.toString('utf8', 0, size), size};
  } finally {
    closeSync(fd);
  }
}

/** Each attempt, including negative resolution, belongs to one consumer lease. */
export class Artifacts {
  readonly observations = new Map<string, Observation>();
  readonly options: MetadataOptions;
  private readonly overlays: ArtifactOverlays;
  private readonly inputs = new Set<string>();
  private supplementBytes = 0;
  private readonly manifestBudget: ManifestReadBudget;
  constructor(
    options: MetadataOptions,
    overlays: ReadonlyMap<string, string>,
    manifestBudget = new ManifestReadBudget()
  ) {
    this.options = options;
    this.overlays = new ArtifactOverlays(overlays);
    this.manifestBudget = manifestBudget;
  }
  releaseText() {
    for (const observation of this.observations.values()) {
      for (const kind of artifactKinds) {
        const result = observation[kind]?.result;
        if (result?.status === 'read') result.text = '';
      }
    }
  }
  read(root: string, path: string): Artifact {
    return this.readArtifact(root, path, 'supplement');
  }
  readManifest(root: string, path: string): Artifact {
    return this.readArtifact(root, path, 'manifest');
  }
  /** Startup accepts saved manifest bytes only. Observe aliases even on a miss. */
  async readStartupManifest(root: string, path: string): Promise<Artifact> {
    const prior = this.observations.get(path);
    if (
      (prior && prior.root !== root) ||
      (!prior && this.observations.size >= 512)
    )
      return {status: 'blocked', invalidPath: true};
    if (prior?.startupManifest) return prior.startupManifest.result;
    const info = inspect(
      root,
      path,
      this.overlays,
      this.options,
      'startupManifest'
    );
    let saved = info?.text !== undefined ? 'unavailable' : undefined;
    let result: Artifact = info
      ? {status: 'blocked'}
      : {status: 'blocked', invalidPath: true};
    if (info?.file) {
      try {
        const handle = await open(
          info.file,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
        );
        try {
          const before = await handle.stat({bigint: true});
          if (before.isFile()) {
            const stamp = diskStamp(info.file, before);
            if (saved !== undefined) saved = stamp;
            if (
              before.size <= this.manifestBudget.limit() &&
              (saved !== undefined || info.stamp === stamp) &&
              this.manifestBudget.charge(Number(before.size))
            ) {
              const size = Number(before.size);
              const buffer = Buffer.alloc(size + 1);
              let read = 0;
              while (read < buffer.length) {
                const {bytesRead} = await handle.read(
                  buffer,
                  read,
                  buffer.length - read,
                  read
                );
                if (!bytesRead) break;
                read += bytesRead;
              }
              if (
                read === size &&
                diskStamp(info.file, await handle.stat({bigint: true})) ===
                  stamp
              ) {
                const text = buffer.toString('utf8', 0, size);
                this.options.observe?.('reads', size);
                if (info.text === undefined || info.text === text)
                  result = {status: 'read', file: info.file, text};
              }
            }
          }
        } finally {
          await handle.close();
        }
      } catch {
        /* A failed read is never evidence of absence. */
      }
    } else if (info?.stamp === 'absent') result = {status: 'absent'};
    return this.record(root, path, 'startupManifest', info, result, saved);
  }
  private readArtifact(
    root: string,
    path: string,
    kind: 'supplement' | 'manifest'
  ): Artifact {
    const blocked = {status: 'blocked', invalidPath: true} as const;
    const prior = this.observations.get(path);
    if (prior && prior.root !== root) return blocked;
    const cached = prior?.[kind];
    if (cached) return cached.result;
    if (!prior && this.observations.size >= 512) return blocked;
    const info = inspect(root, path, this.overlays, this.options, kind);
    const limit =
      kind === 'supplement'
        ? Math.min(
            maxSupplementFileBytes,
            maxSupplementBytes - this.supplementBytes
          )
        : this.manifestBudget.limit();
    let result: Artifact = info ? {status: 'blocked'} : blocked;
    if (info?.file && limit > 0) {
      try {
        const read =
          info.text === undefined
            ? readLocal(info.file, limit, kind === 'manifest')
            : {text: info.text, size: Buffer.byteLength(info.text)};
        if (read) {
          const bytes =
            kind === 'supplement' ? Buffer.byteLength(read.text) : read.size;
          if (kind === 'supplement') this.supplementBytes += bytes;
          if (
            bytes <= limit &&
            (kind === 'supplement' || this.manifestBudget.charge(bytes))
          ) {
            this.options.observe?.('reads', bytes);
            result = {status: 'read', file: info.file, text: read.text};
          }
        }
      } catch {
        /* A failed read is never evidence of absence. */
      }
    } else if (info?.stamp === 'absent') result = {status: 'absent'};
    return this.record(root, path, kind, info, result);
  }
  private record(
    root: string,
    path: string,
    kind: ArtifactKind,
    info: ReturnType<typeof inspect>,
    result: Artifact,
    savedStamp?: string
  ) {
    this.inputs.add(path);
    if (info?.file) this.inputs.add(info.file);
    for (const alias of info?.aliases ?? []) this.inputs.add(alias);
    const observation = this.observations.get(path) ?? {root};
    observation[kind] = {
      result,
      stamp: info?.stamp ?? 'blocked',
      ...(savedStamp && {savedStamp}),
    };
    this.observations.set(path, observation);
    return result;
  }
  matchesOverlays(
    overlays: ReadonlyMap<string, string> = new Map(),
    previous: ReadonlyMap<string, string> = this.overlays.documents
  ) {
    if (this.options.allowRead) return this.current(overlays);
    if (!this.observations.size) return true;
    // During continuous observation a change to an unrelated JS tab
    // needs at most a check of that spelling. Resolve candidate aliases
    // against the inputs we read, including conflicting and retired names.
    for (const path of previous.keys()) {
      if (!overlays.has(path) && this.inputs.has(path)) return false;
    }
    for (const [path, text] of overlays) {
      if (!metadataPath(path) || previous.get(path) === text) continue;
      if (this.inputs.has(path) || this.inputs.has(overlayTarget(path)))
        return false;
    }
    return true;
  }
  current(documents: ReadonlyMap<string, string> = this.overlays.documents) {
    const overlays = new ArtifactOverlays(documents);
    for (const [path, observation] of this.observations) {
      for (const kind of artifactKinds) {
        const read = observation[kind];
        if (!read) continue;
        countWork('artifactChecks');
        const info = inspect(
          observation.root,
          path,
          overlays,
          this.options,
          kind
        );
        if ((info?.stamp ?? 'blocked') !== read.stamp) return false;
        if (
          read.savedStamp &&
          (!info?.file || savedStamp(info.file) !== read.savedStamp)
        )
          return false;
      }
    }
    return true;
  }
  files() {
    return [...this.inputs];
  }
}
