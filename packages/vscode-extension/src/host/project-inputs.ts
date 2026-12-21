import type {
  ServerProjectInputs,
  AnalyzerWork,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {
  existsSync,
  lstatSync,
  realpathSync,
  statSync,
  type BigIntStats,
} from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  normalize,
  relative,
  resolve,
  sep,
} from 'node:path';
import type {ProjectRuntime} from './project-runtime.js';

// Case-only aliases can lead to extra checks, never to an exclusion.
export function pathKey(file: string): string {
  return normalize(file).toLowerCase();
}

interface SourceIndex {
  roots: readonly string[];
  names: Map<string, string>;
  directories: Set<string>;
  physical?: PhysicalPaths;
}
const indexed = new WeakMap<readonly string[], SourceIndex>();

/** A workspace and its non-recursive watch can deliver the same save
 * through a directory link and its physical spelling. Match existing files
 * only. Do not equate distinct editor documents or historical models. */
export function physicalPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

interface ObservedLink {
  target: string;
  directoryVersion?: string | undefined;
}

// A rescan can announce an ancestor link as deleted and recreated without
// touching it. Only a verified directory alias can discard such an event.
// A leaf link may still carry an edit to the target file.
function directoryVersion(file: string, link: BigIntStats) {
  const target = statSync(file, {bigint: true, throwIfNoEntry: false});
  if (!target?.isDirectory()) return;
  return [
    link.dev,
    link.ino,
    link.ctimeNs,
    target.dev,
    target.ino,
    target.ctimeNs,
    target.mtimeNs,
  ].join('/');
}

export function unchangedDirectoryLink(
  file: string,
  physical: string,
  observed: ObservedLink
): boolean {
  if (!observed.directoryVersion || observed.target !== physical) return false;
  try {
    const link = lstatSync(file, {bigint: true});
    return (
      link.isSymbolicLink() &&
      directoryVersion(file, link) === observed.directoryVersion
    );
  } catch {
    return false;
  }
}

interface PhysicalPaths {
  observed: Map<string, string>;
  targets: Map<string, string>;
  names: Map<string, string[]>;
  links: Map<string, ObservedLink>;
}

function sourceIndex(inputs: ServerProjectInputs): SourceIndex {
  let index = indexed.get(inputs.sources);
  if (!index || index.roots !== inputs.roots) {
    const names = new Map<string, string>();
    const directories = new Set<string>();
    const unique = new Set(inputs.sources);
    for (const root of inputs.roots) unique.add(root);
    for (const name of unique) {
      names.set(pathKey(name), name);
      directories.add(dirname(name));
    }
    index = {names, directories, roots: inputs.roots};
    indexed.set(inputs.sources, index);
  }
  return index;
}

// The same continuous observation protects every unchanged lexical path.
// Reuse the physical target that was watched, including ordinary files.
// A directory link can be shared by many inputs or lose its last one.
function resolvePaths(
  paths: Iterable<string>,
  previous?: PhysicalPaths,
  work?: AnalyzerWork
): PhysicalPaths {
  const targets = new Map<string, string>();
  const observed = new Map<string, string>();
  const names = new Map<string, string[]>();
  const links = new Map<string, ObservedLink>();
  const visited = new Set<string>();
  const inspect = (name: string) => {
    if (work)
      work.counts.physicalChecks = (work.counts.physicalChecks ?? 0) + 1;
    return physicalPath(name);
  };
  for (const name of paths) {
    const known = previous?.observed.get(name);
    const resolved = known ?? inspect(name);
    observed.set(name, resolved);
    if (resolved === name) continue;
    targets.set(pathKey(name), resolved);
    const key = pathKey(resolved);
    const aliases = names.get(key);
    if (aliases) aliases.push(name);
    else names.set(key, [name]);
    for (let entry = name; !visited.has(entry); entry = dirname(entry)) {
      visited.add(entry);
      const old = previous?.links.get(entry);
      if (old) {
        links.set(entry, old);
        continue;
      }
      if (known !== undefined) continue;
      try {
        const info = lstatSync(entry, {bigint: true, throwIfNoEntry: false});
        if (info?.isSymbolicLink())
          links.set(entry, {
            target: inspect(entry),
            directoryVersion: directoryVersion(entry, info),
          });
      } catch {
        links.set(entry, {target: inspect(entry)});
      }
    }
  }
  return {observed, targets, links, names};
}

function physicalSources(
  index: SourceIndex,
  previous?: PhysicalPaths,
  work?: AnalyzerWork
) {
  return (index.physical ??= resolvePaths(
    index.names.values(),
    previous,
    work
  ));
}

// A tentative lease and the accepted lease can share a membership while
// observing different supplemental inputs. Each needs its own pre-event
// physical targets, including when a regular file becomes a symlink.
const absent: readonly string[] = [];
type Observation = {
  config?: string;
  parents: readonly string[];
  configResolution: readonly string[] | undefined;
  paths: ReturnType<typeof observePaths>;
};
const watched = new WeakMap<
  SourceIndex,
  WeakMap<readonly string[], WeakMap<readonly string[], Observation>>
>();

// Before the first graph commits, an excluded package can still redirect
// an import between existing files. Cover the package directory as soon as
// tentative membership is available, even with a nested dist manifest.
function tentativePackages(directories: Iterable<string>) {
  const paths = new Set<string>();
  // The graph is still unknown. Observe existing package scopes and
  // nearer candidates, without watching every ancestor of a loose file.
  const scopes = new Map<string, boolean>();
  function observeScope(dir: string): boolean {
    if (basename(dir) === 'node_modules') return false;
    const previous = scopes.get(dir);
    if (previous !== undefined) return previous;
    const manifest = resolve(dir, 'package.json');
    const parent = dirname(dir);
    const relevant =
      existsSync(manifest) || (parent !== dir && observeScope(parent));
    scopes.set(dir, relevant);
    if (relevant) paths.add(manifest);
    return relevant;
  }
  for (const directory of directories) {
    observeScope(directory);
    const parts = directory.split(/[\\/]/);
    const marker = parts.lastIndexOf('node_modules');
    if (marker < 0) continue;
    const end = marker + (parts[marker + 1]?.startsWith('@') ? 3 : 2);
    if (end <= parts.length)
      paths.add(resolve(parts.slice(0, end).join(sep), 'package.json'));
  }
  return paths;
}

function observePaths(
  inputs: ServerProjectInputs,
  prior?: {sources: PhysicalPaths; extra: PhysicalPaths},
  work?: AnalyzerWork
) {
  const index = sourceIndex(inputs);
  const names = [
    ...inputs.extendedConfigs,
    ...(inputs.configResolutionFiles ?? []),
    ...(inputs.configFileName ? [inputs.configFileName] : []),
    ...(inputs.metadataFiles ?? []),
    ...(inputs.resolutionFiles ?? tentativePackages(index.directories)),
  ];
  const sources = physicalSources(index, prior?.sources, work);
  const supplemental = resolvePaths(names, prior?.extra, work);
  const supplementalNames = new Map(names.map((name) => [pathKey(name), name]));
  const links = new Map([...sources.links, ...supplemental.links]);
  const directoryAliases = new Map<string, string[]>();
  for (const [file, link] of links) {
    // A package file can be a symlink without its siblings being linked.
    if (!link.directoryVersion) continue;
    const target = pathKey(link.target);
    const aliases = directoryAliases.get(target) ?? [];
    aliases.push(file);
    directoryAliases.set(target, aliases);
  }
  const paths = new Set(index.names.values());
  const sourceDirectories = new Set(index.directories);
  for (const target of sources.targets.values())
    sourceDirectories.add(dirname(target));
  const directories = new Set(sourceDirectories);
  for (const file of [
    ...names,
    ...sources.targets.values(),
    ...supplemental.targets.values(),
    ...links.keys(),
  ]) {
    paths.add(file);
    directories.add(dirname(file));
  }
  return {
    paths,
    directories,
    sourceDirectories,
    sources,
    extra: supplemental,
    links: new Map([...links].map(([file, target]) => [pathKey(file), target])),
    // A physical-only event for a first declaration has no source entry.
    // Project the changed name through verified directory ancestors only.
    *lookupAliases(file: string) {
      if (!directoryAliases.size) return;
      for (let dir = dirname(file); ; dir = dirname(dir)) {
        for (const alias of directoryAliases.get(pathKey(dir)) ?? [])
          yield resolve(alias, relative(dir, file));
        if (dirname(dir) === dir) break;
      }
    },
    // Use the target observed before the event, even for an initially
    // regular file. Its current real path can already refer to an open tab.
    target(key: string) {
      // A watch on a linked directory may report the physical spelling.
      const alias =
        sources.names.get(key)?.[0] ?? supplemental.names.get(key)?.[0];
      const logical = alias ? pathKey(alias) : key;
      return (
        sources.targets.get(logical) ??
        supplemental.targets.get(logical) ??
        index.names.get(key) ??
        supplementalNames.get(key)
      );
    },
    // Keep every spelling from the previous program. A new candidate
    // may already resolve the event path to a different source.
    sourceNames(key: string) {
      const direct = index.names.get(key);
      const aliases = sources.names.get(key) ?? [];
      return direct ? [direct, ...aliases] : aliases;
    },
    supplemental: supplemental.names,
  };
}

/** The same owner and identical immutable inputs can keep their watches.
 * Transition and generation describe analysis, not the watched paths. */
export function sameInputs(
  a: ServerProjectInputs | undefined,
  b: ServerProjectInputs | undefined
) {
  return (
    !!a &&
    !!b &&
    a.sources === b.sources &&
    a.roots === b.roots &&
    a.extendedConfigs === b.extendedConfigs &&
    a.configResolutionFiles === b.configResolutionFiles &&
    a.references === b.references &&
    a.configFileName === b.configFileName &&
    a.metadataFiles === b.metadataFiles &&
    a.lookupDirectories === b.lookupDirectories &&
    a.resolutionFiles === b.resolutionFiles
  );
}

export function observedPaths(
  inputs: ServerProjectInputs,
  prior?: ServerProjectInputs,
  work?: AnalyzerWork
): ReturnType<typeof observePaths> {
  const index = sourceIndex(inputs);
  let manifests = watched.get(index);
  if (!manifests) watched.set(index, (manifests = new WeakMap()));
  const metadata = inputs.metadataFiles ?? absent;
  let resolutions = manifests.get(metadata);
  if (!resolutions) manifests.set(metadata, (resolutions = new WeakMap()));
  const resolution = inputs.resolutionFiles ?? absent;
  const previous = resolutions.get(resolution);
  if (
    previous &&
    previous.config === inputs.configFileName &&
    previous.parents === inputs.extendedConfigs &&
    previous.configResolution === inputs.configResolutionFiles
  )
    return previous.paths;
  const inherited =
    prior &&
    prior !== inputs &&
    inputs.roots === prior.roots &&
    inputs.configFileName === prior.configFileName &&
    inputs.extendedConfigs === prior.extendedConfigs &&
    inputs.configResolutionFiles === prior.configResolutionFiles &&
    inputs.references === prior.references
      ? observedPaths(prior)
      : undefined;
  const paths = observePaths(inputs, inherited, work);
  resolutions.set(resolution, {
    ...(inputs.configFileName && {config: inputs.configFileName}),
    parents: inputs.extendedConfigs,
    configResolution: inputs.configResolutionFiles,
    paths,
  });
  return paths;
}

/** Resolve physical aliases once per input membership, including leaf links. */
export function sourceName(
  inputs: ServerProjectInputs,
  file: string
): string | undefined {
  const index = sourceIndex(inputs);
  const key = pathKey(file);
  return (
    index.names.get(key) ??
    physicalSource(index, key, pathKey(physicalPath(file)))
  );
}

function physicalSource(index: SourceIndex, key: string, resolved: string) {
  const aliases = physicalSources(index).names;
  return (
    aliases.get(key)?.[0] ??
    index.names.get(resolved) ??
    aliases.get(resolved)?.[0]
  );
}

export function includesSource(
  inputs: ServerProjectInputs,
  file: string
): boolean {
  return sourceName(inputs, file) !== undefined;
}

// Supplemental arrays belong to a single immutable input observation.
// Only lexical keys are reusable. Physical targets are checked separately.
const supplementalKeys = new WeakMap<readonly string[], ReadonlySet<string>>();
function hasInput(paths: readonly string[] | undefined, key: string) {
  if (!paths?.length) return false;
  let keys = supplementalKeys.get(paths);
  if (!keys) {
    keys = new Set(paths.map(pathKey));
    supplementalKeys.set(paths, keys);
  }
  return keys.has(key);
}

/** A directory subscription can exist solely for a manifest, a missing
 * package or a link. Its other entries do not all become project sources.
 * The workspace glob is independent of these additional observations. */
export function maySelectSource(
  input: ServerProjectInputs,
  directory: string,
  file: string
): boolean {
  if (!input.configFileName || !input.lookupDirectories) return true;
  const observed = observedPaths(input);
  const local = pathKey(dirname(input.configFileName));
  const physical = observed.extra.observed.get(input.configFileName);
  const roots = [local, ...(physical ? [pathKey(dirname(physical))] : [])];
  for (const path of [directory, dirname(file)]) {
    const key = pathKey(path);
    if (
      observed.sourceDirectories.has(path) ||
      hasInput(input.lookupDirectories, key) ||
      roots.some((root) => key === root || key.startsWith(root + sep)) ||
      input.references.some((ref) => {
        if (!isAbsolute(ref)) return true;
        const root = pathKey(ref.endsWith('.json') ? dirname(ref) : ref);
        return key === root || key.startsWith(root + sep);
      })
    )
      return true;
  }
  return false;
}

export function mayContribute(
  inputs: ServerProjectInputs | undefined,
  file: string
): boolean {
  if (!inputs?.configFileName || !isAbsolute(file) || !inputs.sources.length) {
    return true;
  }

  const index = sourceIndex(inputs);
  const key = pathKey(file);
  const supplemental = (name: string) =>
    hasInput(inputs.metadataFiles, name) ||
    hasInput(inputs.resolutionFiles, name) ||
    hasInput(inputs.configResolutionFiles, name) ||
    name === pathKey(inputs.configFileName!) ||
    inputs.extendedConfigs.some((path) => pathKey(path) === name);
  if (index.names.has(key) || supplemental(key)) return true;
  const physical = pathKey(physicalPath(file));
  if (
    physicalSource(index, key, physical) ||
    (physical !== key && supplemental(physical))
  )
    return true;
  // A tracked alias need not be the same alias that resolved the
  // package. Match against the targets captured before this event.
  if (
    (inputs.metadataFiles ||
      inputs.resolutionFiles ||
      inputs.configResolutionFiles ||
      inputs.extendedConfigs.length) &&
    observedPaths(inputs).supplemental.has(physical)
  )
    return true;

  return inputs.references.some((ref) => {
    if (!isAbsolute(ref)) {
      return true;
    }
    const dir = pathKey(ref.endsWith('.json') ? dirname(ref) : ref);
    return key === dir || key.startsWith(dir + sep);
  });
}

/** A commit can swap server inputs before the refresh promise settles.
 * The old subscription still owns its pre-event targets during that gap. */
export function activeInputs(runtime: ProjectRuntime) {
  const inputs: ServerProjectInputs[] = [];
  for (const entry of [
    runtime.watches?.inputs,
    runtime.candidateInputs,
    runtime.serverProject?.inputs(),
  ]) {
    if (entry && !inputs.some((previous) => sameInputs(previous, entry)))
      inputs.push(entry);
  }
  return inputs;
}

export function affected(runtime: ProjectRuntime, file: string): boolean {
  if (runtime.structuralChange) return true;
  const current = runtime.serverProject?.inputs();
  if (mayContribute(current, file)) return true;
  const candidate = runtime.candidateInputs;
  if (
    candidate &&
    !sameInputs(candidate, current) &&
    mayContribute(candidate, file)
  )
    return true;
  const watched = runtime.watches?.inputs;
  return (
    !!watched && !sameInputs(watched, current) && mayContribute(watched, file)
  );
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
