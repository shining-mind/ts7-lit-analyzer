import {countWork, readProgramSource} from '../work.js';
import {
  packageName,
  packageSearches,
  type PackageSearches,
} from './package-search.js';
import {existsSync} from 'node:fs';
import {basename, dirname, resolve, sep} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {
  ModuleKind,
  type API,
  type Program,
  type RawCompilerOptions,
} from 'typescript/async';
import {mapInBatches, settledValue} from '../batches.js';
import {lookup as moduleLookup} from '../graph/lookup.js';
import {
  relativeOrAbsolute,
  type ModuleGraph,
  type ModuleDependency,
  type ModuleRecord,
} from '../graph/module-graph.js';
import {
  combine,
  key,
  pathIndex,
  updateIndex,
  type PathIndex,
} from './path-index.js';
import type {DiscoverySnapshot} from './snapshot-factory.js';
import type {ReferenceInputs} from './reference-inputs.js';
import type {SuppliedProgram} from './project-context.js';

interface Lookup {
  importer: string;
  dependency: ModuleDependency;
}

interface DirectoryLookup {
  importer: string;
  dependency?: ModuleDependency;
  reference?: string;
}

interface ResolutionInputs extends PathIndex<Lookup> {
  searches: PackageSearches;
  packages: PathIndex<Lookup & {stem?: string}>;
  directories: PathIndex<DirectoryLookup>;
}

const sourceSuffix = /(?:\.d)?\.[cm]?[jt]sx?$/i;

function hasFileInputs(edge: ModuleDependency) {
  return !!(
    edge.directoryManifest ||
    edge.resolutionInputs?.length ||
    edge.consumerFileName !== edge.resolvedFileName ||
    !relativeOrAbsolute(edge.moduleSpecifier)
  );
}

function hasRelativeLookup(edge: ModuleDependency) {
  return relativeOrAbsolute(edge.moduleSpecifier);
}

const inputs = new WeakMap<ModuleGraph, ResolutionInputs>();

export function observedResolutions(graph: ModuleGraph) {
  const prior = inputs.get(graph);
  if (prior) return prior;
  const observation = collectPaths(graph.modules);
  inputs.set(graph, observation);
  return observation;
}

/** Replace the affected importer contributions only during continuous
 * observation. Disk events and standalone sessions still use fresh evidence. */
export function updateResolutions(
  previous: ModuleGraph,
  graph: ModuleGraph,
  files: readonly string[]
) {
  const prior = observedResolutions(previous);
  if (graph === previous) return prior;
  const before = moduleLookup(previous).modules;
  const after = moduleLookup(graph).modules;
  const observation = patchPaths(prior, before, after, files);
  inputs.set(graph, observation);
  return observation;
}

function patchPaths(
  prior: ResolutionInputs,
  before: ReadonlyMap<string, ModuleUses>,
  after: ReadonlyMap<string, ModuleUses>,
  files: Iterable<string>
) {
  const manifests = new Set<string>();
  const locations = new Set<string>();
  for (const file of files) {
    const next = after.get(file);
    const old = before.get(file);
    if (!isDeepStrictEqual(old?.referencePaths, next?.referencePaths))
      locations.add(file);
    if (old?.dependencies === next?.dependencies) continue;
    const changed = (select: (edge: ModuleDependency) => boolean) =>
      !isDeepStrictEqual(
        old?.dependencies.filter(select) ?? [],
        next?.dependencies.filter(select) ?? []
      );
    if (changed(hasFileInputs)) manifests.add(file);
    if (changed(hasRelativeLookup)) locations.add(file);
  }

  // Moving a relative import does not require checking every package
  // used by the same module. Only the manifest index reads the disk.
  function* replacements(changed: ReadonlySet<string>) {
    for (const file of changed) {
      const current = after.get(file);
      if (current) yield current;
    }
  }
  let observation = prior;
  if (manifests.size) {
    const patch = collectManifests(
      replacements(manifests),
      prior.searches,
      manifests
    );
    observation = {
      ...updateIndex(prior, patch, manifests),
      searches: patch.searches,
      packages: updateIndex(prior.packages, patch.packages, manifests),
      directories: prior.directories,
    };
  }
  if (locations.size) {
    const patch = collectDirectories(replacements(locations));
    observation = {
      ...observation,
      directories: updateIndex(prior.directories, patch, locations),
    };
  }
  return observation;
}

export type ModuleUses = Pick<
  ModuleRecord,
  'fileName' | 'dependencies' | 'referencePaths'
>;

function collectPaths(modules: readonly ModuleUses[]): ResolutionInputs {
  return {
    ...collectManifests(modules),
    directories: collectDirectories(modules),
  };
}

// Retain resolved uses too. A new source can outrank an existing
// declaration or replace a directory entry point.
function collectDirectories(modules: Iterable<ModuleUses>) {
  const directories = pathIndex<DirectoryLookup>();
  for (const {fileName: importer, dependencies, referencePaths} of modules) {
    const dir = dirname(importer);
    for (const name of referencePaths ?? []) {
      const reference = resolve(dir, name);
      const lookup = {importer, reference};
      directories.add(dirname(reference), lookup);
      if (!sourceSuffix.test(reference)) directories.add(reference, lookup);
    }
    for (const dependency of dependencies) {
      if (!hasRelativeLookup(dependency)) continue;
      const target = resolve(dir, dependency.moduleSpecifier);
      const lookup = {importer, dependency};
      directories.add(dirname(target), lookup);
      if (!sourceSuffix.test(target) || dependency.directoryManifest)
        directories.add(target, lookup);
    }
  }
  return directories.finish();
}

function collectManifests(
  modules: Iterable<ModuleUses>,
  observed?: PackageSearches,
  changed?: ReadonlySet<string>
) {
  const files = pathIndex<Lookup>();
  const packages = pathIndex<Lookup & {stem?: string}>();
  const searches = packageSearches(observed, changed);
  for (const module of modules) {
    const importer = module.fileName;
    const search = searches.importer(importer);
    for (const edge of module.dependencies) {
      if (!hasFileInputs(edge)) continue;
      const lookup = {importer, dependency: edge};
      const watch = (path: string | undefined) => files.add(path, lookup);
      watch(edge.directoryManifest);
      for (const path of edge.resolutionInputs ?? []) watch(path);
      if (edge.consumerFileName !== edge.resolvedFileName)
        watch(edge.consumerFileName);
      const name = packageName(edge.moduleSpecifier);
      if (!name && !edge.moduleSpecifier.startsWith('#')) continue;
      for (const path of search()) watch(path);
      if (!name) continue;
      const candidates = search(name);
      for (const path of candidates) {
        watch(path);
        // An installed package can acquire its first declaration without
        // changing its existing manifest or the importing source.
        const root = basename(path) === 'package.json' ? dirname(path) : path;
        if (basename(path) === 'package.json') packages.add(root, lookup);
        // A bare package can also be a single file alongside the directory.
        if (
          root.endsWith(sep + 'node_modules' + sep + name.split('/').join(sep))
        )
          packages.add(dirname(root), {...lookup, stem: key(root)});
      }
    }
  }
  return {
    ...files.finish(),
    packages: packages.finish(),
    searches: searches.result,
  };
}

type ResolutionProgram = Pick<
  DiscoverySnapshot,
  'graph' | 'indexGraph' | 'references'
>;

const referenceObservations = new WeakMap<ReferenceInputs, ResolutionInputs>();

function observeReferences(references: ReferenceInputs) {
  let observation = referenceObservations.get(references);
  if (!observation) {
    observation = collectPaths([...references.imports.values()]);
    referenceObservations.set(references, observation);
  }
  return observation;
}

export function transferReferenceLookups(
  previous: ReferenceInputs,
  current: ReferenceInputs,
  files: Iterable<string>
) {
  const prior = referenceObservations.get(previous);
  if (prior)
    referenceObservations.set(
      current,
      patchPaths(prior, previous.imports, current.imports, files)
    );
}

/** Reference-only lookups participate in the same manifest observation and
 * freshness check as indexed imports. They never enter consumer coverage. */
export function resolutionFiles(
  {graph, indexGraph, references}: ResolutionProgram,
  kind: 'files' | 'directories' = 'files'
) {
  const select = (index: ResolutionInputs) =>
    kind === 'files'
      ? index.paths
      : combine(index.directories.paths, index.packages.paths);
  const paths = select(observedResolutions(indexGraph ?? graph));
  return references?.imports.size
    ? combine(paths, select(observeReferences(references)))
    : paths;
}

/** A file reference names the source directly. Only require an exact
 * match on the current program, never a guess about a substituted suffix. */
export function directlyReferenced(
  program: ResolutionProgram,
  file: string,
  ts: Program
) {
  const target = ts.getCanonicalFileName(file);
  const contains = (inputs: ResolutionInputs) =>
    inputs.directories.lookups
      .get(key(dirname(target)))
      ?.some(
        (entry) =>
          entry.reference && ts.getCanonicalFileName(entry.reference) === target
      );
  return !!(
    contains(observedResolutions(program.indexGraph ?? program.graph)) ||
    (program.references && contains(observeReferences(program.references)))
  );
}

function possibleTarget(change: string, lookup: Lookup) {
  const target = key(
    resolve(dirname(lookup.importer), lookup.dependency.moduleSpecifier)
  );
  const stem = (path: string) => path.replace(sourceSuffix, '');
  const source = stem(change);
  return (
    stem(target) === source ||
    (basename(source) === 'index' && target === dirname(source))
  );
}

// The native module resolver does not resolve triple-slash type directives.
// Consult the actual directive on the candidate importer, only when an
// observed declaration could satisfy a previously missing relative name.
async function verifyTypeReference(
  supplied: SuppliedProgram,
  importer: string,
  changes: readonly string[]
) {
  supplied.assertCurrent?.();
  const program = supplied.project.program;
  const source = await readProgramSource(program, importer);
  for (const directive of source?.typeReferenceDirectives ?? []) {
    if (!relativeOrAbsolute(directive.fileName)) continue;
    const canonical = (name: string) => program.getCanonicalFileName(name);
    const target = canonical(resolve(dirname(importer), directive.fileName));
    const index = resolve(target, 'index.d.ts');
    const file = target + '.d.ts';
    const arrivals = changes.filter(
      (name) =>
        matchesTypeReference(canonical(name), target) && existsSync(name)
    );
    if (!arrivals.length) continue;
    countWork('resolutionChecks');
    const selected =
      await program.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(
        directive,
        importer
      );
    // In a relative declaration lookup a direct file precedes the default
    // directory entry point. The reverse arrival need not change the result.
    const path = selected?.originalPath ?? selected?.resolvedFileName;
    if (
      !path ||
      (canonical(path) === index &&
        arrivals.some((name) => canonical(name) === file))
    ) {
      supplied.metadataChanged?.();
      throw new Error('The server has not synchronized a type reference.');
    }
  }
}

function matchesTypeReference(name: string, reference: string) {
  return (
    name === reference ||
    name === reference + '.d.ts' ||
    name === resolve(reference, 'index.d.ts')
  );
}

/** A file event can precede the language server's resolution update. Use a
 * fresh native lookup only as a veto, only for the affected edges. All
 * discovery and type queries still use the leased program. */
export async function verifyResolutions(
  api: API<boolean>,
  compiler: RawCompilerOptions,
  supplied: SuppliedProgram,
  current: ResolutionProgram,
  previous?: ResolutionProgram
) {
  if (!supplied.resolutionChanges?.size) return;
  const events = [...supplied.resolutionChanges];
  const changes = events.map(key);
  const typeReferences = new Map<string, string[]>();
  const affected = new Map<string, Lookup>();
  const identity = ({importer, dependency}: Lookup) =>
    JSON.stringify([
      importer,
      dependency.moduleSpecifier,
      dependency.resolutionMode,
    ]);
  function include(
    {lookups, directories, packages}: ResolutionInputs,
    active: boolean
  ) {
    for (const [i, change] of changes.entries()) {
      if (sourceSuffix.test(change)) {
        for (const entry of packages.lookups.get(dirname(change)) ?? [])
          if (!entry.stem || entry.stem === change.replace(sourceSuffix, ''))
            affected.set(identity(entry), entry);
      }
      for (const {importer, dependency, reference} of directories.lookups.get(
        dirname(change)
      ) ?? []) {
        if (!dependency) {
          if (
            active &&
            !compiler.noResolve &&
            reference &&
            change.endsWith('.d.ts') &&
            matchesTypeReference(change, key(reference))
          ) {
            const files = typeReferences.get(importer) ?? [];
            files.push(events[i]);
            typeReferences.set(importer, files);
          }
          continue;
        }
        const entry = {importer, dependency};
        if (possibleTarget(change, entry)) affected.set(identity(entry), entry);
      }
    }
    for (const [file, entries] of lookups) {
      if (
        changes.some(
          (change) =>
            file === change ||
            file.startsWith(change + sep) ||
            change.startsWith(file + sep)
        )
      ) {
        for (const entry of entries) affected.set(identity(entry), entry);
      }
    }
  }
  for (const candidate of [previous, current]) {
    if (!candidate) continue;
    include(
      observedResolutions(candidate.indexGraph ?? candidate.graph),
      candidate === current
    );
    if (candidate.references?.imports.size) {
      include(observeReferences(candidate.references), candidate === current);
    }
  }

  if (typeReferences.size)
    await mapInBatches([...typeReferences], 32, ([importer, files]) =>
      verifyTypeReference(supplied, importer, files)
    );
  if (!affected.size) return;
  // A package can disappear while the server is still returning its old
  // target. Check the surviving import syntax against both observation sets.
  const surviving: Lookup[] = [];
  const modules = moduleLookup(current.indexGraph ?? current.graph).modules;
  const importers = new Set(
    Array.from(affected.values(), (entry) => entry.importer)
  );
  for (const importer of importers) {
    const edges =
      modules.get(importer)?.dependencies ??
      current.references?.imports.get(importer)?.dependencies;
    for (const dependency of edges ?? []) {
      const lookup = {importer, dependency};
      if (affected.delete(identity(lookup))) surviving.push(lookup);
    }
  }
  if (!surviving.length) return;
  supplied.assertCurrent?.();
  const resolver = await api.createModuleResolver(compiler);
  try {
    await mapInBatches(surviving, 32, async ({importer, dependency}) => {
      supplied.assertCurrent?.();
      const {moduleSpecifier, resolutionMode} = dependency;
      countWork('resolutionChecks');
      const [leased, fresh] = await Promise.allSettled([
        supplied.project.program.getResolvedModule(
          importer,
          moduleSpecifier,
          resolutionMode ?? ModuleKind.None
        ),
        resolver.resolveModuleName(
          moduleSpecifier,
          dirname(importer),
          resolutionMode
        ),
      ]);
      const current = settledValue(leased);
      const next = settledValue(fresh).resolvedModule;
      if (
        current?.resolvedFileName !== next?.resolvedFileName ||
        current?.originalPath !== next?.originalPath ||
        !isDeepStrictEqual(current?.packageId, next?.packageId)
      ) {
        supplied.metadataChanged?.();
        throw new Error('The server has not synchronized package resolution.');
      }
    });
  } finally {
    await resolver.dispose();
  }
}
