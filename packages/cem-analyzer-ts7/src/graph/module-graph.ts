import {readProgramSource, countWork} from '../work.js';
import {dirname, isAbsolute, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

import {
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isImportTypeNode,
  isNamedImports,
  isLiteralTypeNode,
  isModuleDeclaration,
  isSourceFile,
  isStringLiteral,
  isStringLiteralLikeNode,
  isExpressionStatement,
  isVoidExpression,
  SyntaxKind,
  type ModuleDeclaration,
  type Node,
  type SourceFile,
  type StringLiteralLikeNode,
} from 'typescript/ast';
import {
  ModuleKind,
  ModuleResolutionKind,
  type API,
  type ModuleResolver,
  type Program,
  type Project,
  type RawCompilerOptions,
  type ResolutionMode,
  type ResolvedModule,
  type Snapshot,
} from 'typescript/async';

import {mapInBatches} from '../batches.js';

export interface ModuleProvenance {
  moduleSpecifier?: string;
  importerFileName?: string;
  consumerFileName: string;
}

export interface ModuleDependency {
  moduleSpecifier: string;
  resolutionMode: ResolutionMode | undefined;
  resolvedFileName?: string;
  ambient?: true;
  /** A bare import contributes reachability, without a local symbol binding. */
  sideEffectOnly?: true;
  implementationFileName?: string;
  consumerFileName?: string;
  /** A package link can resolve to a workspace path outside node_modules. */
  externalLibrary?: true;
  packageName?: string;
  packageVersion?: string;
  resolutionInputs?: readonly string[];
  /** A possible lookup dependency, never evidence of package identity. */
  directoryManifest?: string;
}

export interface ModuleRecord {
  fileName: string;
  packageName?: string;
  packageVersion?: string;
  provenance: ModuleProvenance[];
  /** A path directive does not create an import or a component edge. */
  referencePaths?: readonly string[];
  dependencies: readonly ModuleDependency[];
}

/** Keep path and relative type directives separate from import coverage. */
export function referencePaths(file: SourceFile) {
  const paths = file.referencedFiles.map((ref) => ref.fileName);
  for (const {fileName} of file.typeReferenceDirectives) {
    if (relativeOrAbsolute(fileName)) paths.push(fileName);
  }
  return paths.length ? {referencePaths: paths} : {};
}

export function relativeOrAbsolute(name: string) {
  return /^\.{1,2}(?:[\\/]|$)/.test(name) || isAbsolute(name);
}

export interface UnresolvedModule {
  fileName: string;
  moduleSpecifier: string;
}

export interface ModuleGraph {
  leaves?: ReadonlySet<string> | undefined;
  rootFiles: string[];
  modules: ModuleRecord[];
  unresolvedModules: UnresolvedModule[];
  moduleResolutionFallbackCount?: number;
}

export interface ProjectSnapshot {
  leaves?: ReadonlyMap<string, string> | undefined;
  snapshot: Snapshot;
  project: Project;
}

interface PreviousModuleGraph {
  graph: ModuleGraph;
  changedFiles: readonly string[];
}

interface ModuleGraphOptions {
  /** The owner observed every change to source and resolution inputs. */
  observedImporters?: {
    modules: ReadonlyMap<string, ModuleRecord>;
    usage: ReadonlyMap<string, readonly string[]>;
  };
  api: API<boolean>;
  /** A supplied program may only traverse sources already in its graph. */
  includeImplementation?: (path: string) => boolean;
  programFiles?: ReadonlySet<string> | undefined;
  initial: ProjectSnapshot;
  retire?: (snapshot: Snapshot) => Promise<void>;
  rootFiles: readonly string[];
  initialProgramRoots?: readonly string[];
  retainProgramRoots?: readonly string[];
  compilerOptions: RawCompilerOptions;
  fileExists(fileName: string): boolean;
  reload(
    rootFiles: readonly string[],
    base: ProjectSnapshot
  ): Promise<ProjectSnapshot>;
  previous?: PreviousModuleGraph;
  /** A canonical successor must check even unchanged importers against TS7. */
  verifyResolutions?: boolean;
  createResolver?(): Promise<ModuleResolver>;
  collectModuleResolutionFallbackCount?: boolean;
}

interface ModuleSpecifier {
  text: string;
  sideEffectOnly?: boolean | undefined;
  readonly resolutionMode: ResolutionMode | undefined;
  node: StringLiteralLikeNode;
}

// Resolution depends on the use site as well as the spelling. Keep this
// fingerprint syntactic. The checker may give two occurrences in one file
// different effective modes, especially for NodeNext and import types.
export function usageKey({
  text,
  node,
  resolutionMode,
  sideEffectOnly,
}: ModuleSpecifier) {
  const parent = node.parent;
  const usage = parent && isLiteralTypeNode(parent) ? parent.parent : parent;
  const attributes =
    usage &&
    (isImportDeclaration(usage) ||
      isExportDeclaration(usage) ||
      isImportTypeNode(usage))
      ? usage.attributes
      : undefined;
  const phase =
    usage && isImportDeclaration(usage)
      ? usage.importClause?.phaseModifier
      : undefined;
  return JSON.stringify([
    text,
    resolutionMode,
    usage?.kind,
    phase,
    sideEffectOnly,
    attributes &&
      node.getSourceFile().text.slice(attributes.pos, attributes.end),
  ]);
}

function nodeResolution({module, moduleResolution}: RawCompilerOptions) {
  if (moduleResolution !== undefined)
    return (
      moduleResolution === ModuleResolutionKind.Node16 ||
      moduleResolution === ModuleResolutionKind.NodeNext
    );
  return (
    module === undefined ||
    (module >= ModuleKind.Node16 && module <= ModuleKind.NodeNext)
  );
}

/** Resolve use sites that can select a different Node condition. Unattributed
 * static imports share the file's format. An import expression in a CommonJS
 * file or a type with a resolution-mode attribute can use a different mode. */
function usageMode(
  specifier: ModuleSpecifier,
  file: SourceFile,
  project: Project,
  staticModes: Map<string, Promise<ModuleKind>> | undefined
) {
  if (specifier.resolutionMode !== ModuleKind.ESNext) return;
  const relative = relativeOrAbsolute(specifier.text);
  if (!staticModes && relative) return;
  const usage = specifier.node.parent;
  if (staticModes && usage && isCallExpression(usage)) return;
  if (
    !staticModes &&
    file.isDeclarationFile &&
    !(
      usage &&
      isImportDeclaration(usage) &&
      usage.importClause &&
      usage.importClause.phaseModifier !== SyntaxKind.TypeKeyword
    )
  )
    return;
  const plain =
    usage &&
    (isImportDeclaration(usage) || isExportDeclaration(usage)) &&
    !usage.attributes;
  const cache = plain ? staticModes : undefined;
  const known = cache?.get(file.fileName);
  if (known) return known;
  countWork('modeChecks');
  const mode = project.program.getModeForUsageLocation(
    file.fileName,
    specifier.node
  );
  cache?.set(file.fileName, mode);
  return mode;
}

function previousEdges(
  previous: ModuleRecord | undefined,
  usage: readonly string[] | undefined
) {
  if (!previous || !usage || usage.length !== previous.dependencies.length)
    return;
  const byUse = new Map<string, ModuleDependency>();
  const byMode = new Map<string, ModuleDependency>();
  for (const [i, edge] of previous.dependencies.entries()) {
    byUse.set(usage[i], edge);
    byMode.set(resolutionKey(edge.moduleSpecifier, edge.resolutionMode), edge);
  }
  return {byUse, byMode};
}

function resolutionKey(text: string, mode: ResolutionMode | undefined) {
  return JSON.stringify([text, mode]);
}

type ProgramResolution = ReturnType<Program['getResolvedModule']>;

interface EarlyResolutions {
  readonly inherited?: ReadonlyMap<string, ResolvedModule>;
  local?: Map<string, ProgramResolution | ResolvedModule>;
}

const earlyResolutions = new WeakMap<Program, EarlyResolutions>();

/** Only completed, positive lookups can outlive their program's lease. */
export function reuseRuntimeResolutions(previous: Program, current: Program) {
  const prior = earlyResolutions.get(previous);
  if (!prior || earlyResolutions.has(current)) {
    return;
  }

  // Share the immutable evidence across keystrokes until a new lookup occurs.
  let inherited = prior.inherited;
  if (prior.local) {
    const resolved = new Map(inherited);
    for (const [key, value] of prior.local) {
      if ('resolvedFileName' in value) {
        resolved.set(key, value);
      }
    }

    inherited = resolved;
  }

  if (inherited?.size) {
    earlyResolutions.set(current, {inherited});
  }
}

function programResolution(
  program: Program,
  file: string,
  name: string,
  mode: ResolutionMode | undefined,
  retain = false
) {
  let early = earlyResolutions.get(program);
  if (!early && retain) {
    early = {};
    earlyResolutions.set(program, early);
  }

  const key = early && JSON.stringify([file, name, mode]);
  const prior =
    key === undefined
      ? undefined
      : (early?.inherited?.get(key) ?? early?.local?.get(key));
  if (prior) {
    return prior;
  }

  const resolution = program.getResolvedModule(
    file,
    name,
    mode ?? ModuleKind.None
  );
  if (early && key !== undefined && retain) {
    const local = (early.local ??= new Map());
    const pending = resolution.then((result) => {
      if (result) {
        local.set(key, result);
      }
      return result;
    });
    local.set(key, pending);
    return pending;
  }

  return resolution;
}

/** Use the admitted program for this consumer's direct static runtime imports. */
export async function directRuntimeImports(
  project: Project,
  file: SourceFile,
  exists: (file: string) => boolean
) {
  const modes = nodeResolution(project.parsedCommandLine.options)
    ? new Map<string, Promise<ModuleKind>>()
    : undefined;
  const imports = getModuleSpecifiers(file).filter(({node}) => {
    const declaration = node.parent;
    if (!isImportDeclaration(declaration) || declaration.parent !== file)
      return false;
    const clause = declaration.importClause;
    if (clause?.phaseModifier === SyntaxKind.TypeKeyword) return false;
    const names = clause?.namedBindings;
    return !clause?.name &&
      names &&
      isNamedImports(names) &&
      names.elements.length
      ? names.elements.some((item) => !item.isTypeOnly)
      : true;
  });
  return mapInBatches(imports, 32, async (specifier) => {
    const mode =
      (await usageMode(specifier, file, project, modes)) === ModuleKind.CommonJS
        ? ModuleKind.CommonJS
        : specifier.resolutionMode;
    const edge = resolutionInput(
      file.fileName,
      specifier.text,
      mode,
      specifier.sideEffectOnly
    );
    const resolved = await programResolution(
      project.program,
      file.fileName,
      specifier.text,
      mode,
      true
    );
    if (resolved)
      recordResolution(
        edge,
        normalizeFileName(resolved.resolvedFileName),
        resolved,
        exists
      );
    return edge;
  });
}

interface PackageHint {
  packageName?: string;
  packageVersion?: string;
}

export async function buildModuleGraph(
  options: ModuleGraphOptions
): Promise<ProjectSnapshot & {graph: ModuleGraph}> {
  const existence = new Map<string, boolean>();
  function fileExists(file: string): boolean {
    const cached = existence.get(file);
    if (cached !== undefined) return cached;
    const exists = options.fileExists(file);
    existence.set(file, exists);
    return exists;
  }

  function inProgram(file: string): boolean {
    return options.programFiles
      ? options.programFiles.has(file)
      : fileExists(file);
  }

  const resolver = options.programFiles
    ? undefined
    : options.createResolver
      ? await options.createResolver()
      : await options.api.createModuleResolver(options.compilerOptions);
  const retire = options.retire ?? ((snapshot: Snapshot) => snapshot.dispose());
  let current = options.initial;
  const nativeNodeModes =
    options.programFiles && nodeResolution(options.compilerOptions);
  try {
    const rootFiles = normalizeFiles(options.rootFiles);
    const includedRoots = new Set(
      normalizeFiles(options.initialProgramRoots ?? rootFiles)
    );
    const changedFiles = new Set(
      (options.previous?.changedFiles ?? []).map(normalizeFileName)
    );
    const previousModules =
      options.observedImporters?.modules ??
      new Map(
        (options.previous?.graph.modules ?? []).map((module) => [
          module.fileName,
          module,
        ])
      );
    const modules = new Map<string, ModuleRecord>();
    const packageHints = new Map<string, PackageHint>();
    let programRootCount = includedRoots.size;
    let available: Set<string> | undefined;
    const queued = new Set(rootFiles);
    let moduleResolutionFallbackCount = 0;
    let pending = [...rootFiles];

    while (pending.length > 0) {
      const nextPending: string[] = [];
      const fresh = pending.filter((fileName) => {
        const previous = previousModules.get(fileName);
        return (
          !previous ||
          (options.verifyResolutions && previous.dependencies.length > 0) ||
          (options.observedImporters
            ? changedFiles.has(fileName)
            : !canReuseModuleResolutions(previous, changedFiles))
        );
      });

      // Replaying known edges requires no native work. Expand only before
      // reading new sources, or once at the end for the final program.
      if (
        !options.programFiles &&
        fresh.length &&
        includedRoots.size !== programRootCount
      ) {
        // Reinstalling a large declaration layer on every BFS step can cost
        // more than decoding its AST. Defer root promotion for known members
        // until a missing input needs it or the final program is requested.
        if (current.leaves?.size) {
          available ??= new Set(
            await current.project.program.getSourceFileNames()
          );
        }
        if (!available || fresh.some((file) => !available?.has(file))) {
          const next = await options.reload([...includedRoots], current);
          await retire(current.snapshot);
          current = next;
          available = undefined;
          programRootCount = includedRoots.size;
        }
      }

      countWork('graphModules', pending.length);
      const sources = await mapInBatches(fresh, 64, async (fileName) => {
        if (current.leaves?.has(fileName)) {
          return {
            fileName,
            sourceFile: undefined,
            dependencies: [] as ModuleDependency[],
          };
        }
        const sourceFile = await readProgramSource(
          current.project.program,
          fileName
        );
        if (!sourceFile)
          throw new Error(`Semantic root was not included: ${fileName}`);
        return {
          fileName: sourceFile.fileName,
          sourceFile,
          dependencies: [] as ModuleDependency[],
        };
      });

      const lookups = sources.flatMap((source) => {
        if (!source.sourceFile) return [];
        const {fileName, sourceFile, dependencies} = source;
        const previous =
          options.verifyResolutions && !changedFiles.has(fileName)
            ? previousModules.get(fileName)
            : undefined;
        // A manifest edit can change the Node mode without changing the use.
        const specifiers =
          previous && !nativeNodeModes
            ? verifiedSpecifiers(source.sourceFile, previous)
            : getModuleSpecifiers(source.sourceFile);

        const observed = previousEdges(
          previousModules.get(fileName),
          options.observedImporters?.usage.get(fileName)
        );
        const input = {sourceFile, dependencies, observed};
        return specifiers.map((specifier) => ({source: input, specifier}));
      });

      // The resolver is directory-based. Only coalesce identical inputs
      // within this native snapshot. Checker fallbacks remain file-specific.
      const resolutions = new Map<
        string,
        ReturnType<ModuleResolver['resolveModuleName']>
      >();
      const staticModes = nativeNodeModes
        ? new Map<string, Promise<ModuleKind>>()
        : undefined;
      const dependencies = await mapInBatches(
        lookups,
        128,
        async ({source, specifier}) => {
          const cached = source.observed?.byUse.get(usageKey(specifier));
          if (cached) return cached;
          const mode = usageMode(
            specifier,
            source.sourceFile,
            current.project,
            staticModes
          );
          const resolutionMode =
            mode && (await mode) === ModuleKind.CommonJS
              ? ModuleKind.CommonJS
              : specifier.resolutionMode;
          const sideEffectOnly = specifier.sideEffectOnly;
          if (source.observed) {
            const edge = source.observed.byMode.get(
              resolutionKey(specifier.text, resolutionMode)
            );
            if (edge) {
              if (!!edge.sideEffectOnly === !!sideEffectOnly) return edge;
              const copy = {...edge};
              if (sideEffectOnly) copy.sideEffectOnly = true;
              else delete copy.sideEffectOnly;
              return copy;
            }
          }
          let directoryResult;
          if (resolver) {
            const directory = dirname(source.sourceFile.fileName);
            const key = JSON.stringify([
              directory,
              specifier.text,
              resolutionMode,
            ]);
            let resolution = resolutions.get(key);
            if (!resolution) {
              resolution = resolver.resolveModuleName(
                specifier.text,
                directory,
                resolutionMode,
                {snapshot: current.snapshot}
              );
              resolutions.set(key, resolution);
            }
            directoryResult = await resolution;
          }
          if (!directoryResult?.resolvedModule) countWork('resolutionChecks');
          const resolved =
            directoryResult?.resolvedModule ??
            (await programResolution(
              current.project.program,
              source.sourceFile.fileName,
              specifier.text,
              resolutionMode
            ));
          const dependency = resolutionInput(
            source.sourceFile.fileName,
            specifier.text,
            resolutionMode,
            sideEffectOnly
          );
          let resolvedFileName = resolved
            ? normalizeFileName(resolved.resolvedFileName)
            : undefined;
          if (!resolvedFileName || !inProgram(resolvedFileName)) {
            countWork('resolutionFallbacks');
            if (options.collectModuleResolutionFallbackCount)
              moduleResolutionFallbackCount++;
            const declaration = await resolveModuleDeclaration(
              current.project,
              specifier
            );

            if (!declaration) {
              return dependency;
            }

            if (isModuleDeclaration(declaration)) {
              dependency.ambient = true;
              return dependency;
            }

            resolvedFileName = declaration.fileName;
          }

          recordResolution(dependency, resolvedFileName, resolved, fileExists);
          const implementation = getImplementationFileName(resolvedFileName);
          if (
            implementation &&
            (options.includeImplementation?.(implementation) ?? true) &&
            inProgram(implementation)
          )
            dependency.implementationFileName = implementation;
          return dependency;
        }
      );

      for (const [index, dependency] of dependencies.entries()) {
        lookups[index].source.dependencies.push(dependency);
      }

      // Publish hints and edges in breadth-first order, independent of RPC completion.
      let cursor = 0;
      for (const fileName of pending) {
        const previous = previousModules.get(fileName);
        if (fresh[cursor] === fileName) {
          const {
            fileName: canonical,
            dependencies,
            sourceFile,
          } = sources[cursor++];
          const hint =
            packageHints.get(fileName) ??
            (options.programFiles ? undefined : previous);
          // Keep the verified edges themselves, including target and package
          // metadata. Reachability and provenance always belong to this graph.
          const prior = previous?.dependencies;
          modules.set(fileName, {
            fileName: canonical,
            ...(options.programFiles &&
              sourceFile &&
              referencePaths(sourceFile)),
            ...(hint?.packageName ? {packageName: hint.packageName} : {}),
            ...(hint?.packageVersion
              ? {packageVersion: hint.packageVersion}
              : {}),
            provenance: [],
            dependencies:
              prior &&
              (options.verifyResolutions || options.observedImporters) &&
              isDeepStrictEqual(prior, dependencies)
                ? prior
                : dependencies,
          });
        } else {
          modules.set(
            fileName,
            options.programFiles
              ? {
                  fileName,
                  ...packageHints.get(fileName),
                  dependencies: previous!.dependencies,
                  ...(previous!.referencePaths && {
                    referencePaths: previous!.referencePaths,
                  }),
                  provenance: [],
                }
              : {...previous!, provenance: []}
          );
        }

        countWork('graphEdges', modules.get(fileName)!.dependencies.length);
        for (const dependency of modules.get(fileName)!.dependencies) {
          for (const dependencyFile of dependencyFiles(dependency))
            queueModule(dependencyFile, dependency);
        }
      }

      pending = nextPending;

      function queueModule(
        fileName: string,
        dependency: ModuleDependency
      ): void {
        // A watched update only needs to resolve the changed importers
        // and any newly reached files. Known targets are already indexed.
        if (options.observedImporters?.modules.has(fileName)) return;
        const canonicalFileName = normalizeFileName(fileName);
        if (!packageHints.has(canonicalFileName)) {
          packageHints.set(canonicalFileName, {
            ...(dependency.packageName
              ? {packageName: dependency.packageName}
              : {}),
            ...(dependency.packageVersion
              ? {packageVersion: dependency.packageVersion}
              : {}),
          });
        }
        includedRoots.add(canonicalFileName);
        if (!queued.has(canonicalFileName)) {
          queued.add(canonicalFileName);
          nextPending.push(canonicalFileName);
        }
      }
    }

    addProvenance(rootFiles, modules);
    const prune = [...includedRoots].some((fileName) => !modules.has(fileName));
    if (
      !options.programFiles &&
      (prune || programRootCount !== includedRoots.size)
    ) {
      const next = await options.reload(
        [
          ...new Set([
            ...(prune ? (options.retainProgramRoots ?? []) : includedRoots),
            ...modules.keys(),
          ]),
        ],
        current
      );
      await retire(current.snapshot);
      current = next;
    }

    if (current.leaves?.size) {
      const names = new Set<string>(
        await current.project.program.getSourceFileNames()
      );
      for (const name of current.leaves.keys()) {
        if (modules.has(name) && !names.has(name))
          throw new Error(`Semantic root was not included: ${name}`);
      }
    }
    return {
      ...current,
      graph: {
        ...(current.leaves?.size
          ? {leaves: new Set(current.leaves.keys())}
          : {}),
        rootFiles,
        modules: [...modules.values()],
        unresolvedModules: [...modules.values()].flatMap((module) =>
          module.dependencies
            .filter(
              (dependency) =>
                !dependency.resolvedFileName && !dependency.ambient
            )
            .map((dependency) => ({
              fileName: module.fileName,
              moduleSpecifier: dependency.moduleSpecifier,
            }))
        ),
        ...(options.collectModuleResolutionFallbackCount
          ? {moduleResolutionFallbackCount}
          : {}),
      },
    };
  } catch (error) {
    await retire(current.snapshot);
    throw error;
  } finally {
    await resolver?.dispose();
  }
}

/** A manifest can change edges without editing either endpoint. Include
 * removed registration modules and newly reachable registration evidence. */
export function manifestChanges(
  before: ModuleGraph,
  after: ModuleGraph,
  changed: readonly string[]
): ReadonlySet<string> {
  const inputs = new Set(changed);
  const old = new Map(before.modules.map((m) => [m.fileName, m]));
  const files = new Set(changed);
  for (const module of after.modules) {
    const previous = old.get(module.fileName);
    if (
      !previous ||
      previous.dependencies.some(
        (edge) =>
          (edge.directoryManifest && inputs.has(edge.directoryManifest)) ||
          edge.resolutionInputs?.some((path) => inputs.has(path))
      ) ||
      !isDeepStrictEqual(previous.provenance, module.provenance)
    )
      files.add(module.fileName);
    old.delete(module.fileName);
  }
  for (const name of old.keys()) files.add(name);
  return getAffectedModuleFiles(before, [...files]);
}

export function getAffectedModuleFiles(
  graph: ModuleGraph,
  changedFiles: readonly string[]
): ReadonlySet<string> {
  const affected = new Set(changedFiles.map(normalizeFileName));
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const module of graph.modules) {
      const implementationFileName = getImplementationFileName(module.fileName);
      if (
        implementationFileName !== undefined &&
        affected.has(implementationFileName) &&
        !affected.has(module.fileName)
      ) {
        affected.add(module.fileName);
        expanded = true;
      }
      if (
        affected.has(module.fileName) &&
        implementationFileName !== undefined &&
        graph.modules.some(
          (candidate) => candidate.fileName === implementationFileName
        ) &&
        !affected.has(implementationFileName)
      ) {
        affected.add(implementationFileName);
        expanded = true;
      }
      for (const provenance of module.provenance) {
        if (
          provenance.importerFileName !== undefined &&
          affected.has(module.fileName) &&
          !affected.has(provenance.importerFileName)
        ) {
          affected.add(provenance.importerFileName);
          expanded = true;
        }
      }
    }
  }
  return affected;
}

function canReuseModuleResolutions(
  module: ModuleRecord,
  changedFiles: ReadonlySet<string>
): boolean {
  if (changedFiles.has(module.fileName)) {
    return false;
  }
  if (changedFiles.size === 0) {
    return true;
  }
  return module.dependencies.every(
    (dependency) =>
      dependency.resolvedFileName !== undefined &&
      (!dependency.directoryManifest ||
        !changedFiles.has(dependency.directoryManifest)) &&
      !(dependency.resolutionInputs ?? []).some((fileName) =>
        changedFiles.has(fileName)
      )
  );
}

export function resolutionInput(
  importer: string,
  moduleSpecifier: string,
  resolutionMode: ResolutionMode | undefined,
  sideEffectOnly = false
) {
  const dependency: ModuleDependency = {
    moduleSpecifier,
    resolutionMode,
    ...(sideEffectOnly && {sideEffectOnly: true}),
  };
  if (
    resolutionMode === ModuleKind.CommonJS &&
    /^\.{1,2}(?:[/\\]|$)/.test(moduleSpecifier)
  ) {
    dependency.directoryManifest = resolve(
      dirname(importer),
      moduleSpecifier,
      'package.json'
    );
  }
  return dependency;
}

/** Record neutral lookup evidence for both graph and reference-only uses. */
export function recordResolution(
  dependency: ModuleDependency,
  resolvedFileName: string,
  resolved: ResolvedModule | undefined,
  fileExists: (path: string) => boolean
) {
  dependency.resolvedFileName = resolvedFileName;
  if (
    resolved?.isExternalLibraryImport &&
    !resolvedFileName.replaceAll('\\', '/').includes('/node_modules/')
  )
    dependency.externalLibrary = true;
  dependency.consumerFileName = resolved?.originalPath ?? resolvedFileName;
  if (resolved?.packageId) {
    dependency.packageName = resolved.packageId.name;
    dependency.packageVersion = resolved.packageId.version;
  }

  if (
    resolved?.packageId ||
    resolved?.isExternalLibraryImport ||
    (!dependency.moduleSpecifier.startsWith('.') &&
      resolvedFileName.includes('/node_modules/'))
  ) {
    const inputs = findPackageManifests(
      [resolvedFileName, dependency.consumerFileName],
      fileExists
    );
    if (inputs.length) dependency.resolutionInputs = inputs;
  }
}

export function findPackageManifests(
  fileNames: readonly string[],
  fileExists: (fileName: string) => boolean
): string[] {
  const manifests = new Set<string>();
  for (const fileName of fileNames) {
    let directory = dirname(normalizeFileName(fileName));
    while (true) {
      const manifest = resolve(directory, 'package.json');
      if (fileExists(manifest)) {
        manifests.add(manifest);
        break;
      }
      const parent = dirname(directory);
      if (parent === directory) {
        break;
      }
      directory = parent;
    }
  }
  return [...manifests];
}

export function dependencyFiles(dependency: ModuleDependency): string[] {
  return [
    dependency.resolvedFileName,
    dependency.implementationFileName,
  ].filter((fileName): fileName is string => fileName !== undefined);
}

export function addProvenance(
  rootFiles: readonly string[],
  modules: Map<string, ModuleRecord>
): void {
  for (const rootFile of rootFiles) {
    const module = modules.get(rootFile);
    if (module) {
      addUniqueProvenance(module, {consumerFileName: rootFile});
    }
  }
  for (const module of modules.values()) {
    for (const dependency of module.dependencies) {
      if (!dependency.resolvedFileName || !dependency.consumerFileName) {
        continue;
      }

      for (const fileName of dependencyFiles(dependency)) {
        const dependencyModule = modules.get(fileName);
        if (dependencyModule) {
          addUniqueProvenance(dependencyModule, {
            moduleSpecifier: dependency.moduleSpecifier,
            importerFileName: module.fileName,
            consumerFileName: dependency.consumerFileName,
          });
        }
      }
    }
  }
}

export function addUniqueProvenance(
  module: ModuleRecord,
  provenance: ModuleProvenance
): void {
  // Each importer contributes a contiguous group. Compare only that
  // group, even when thousands of consumers use the same package.
  const entries = module.provenance;
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i];
    if (item.importerFileName !== provenance.importerFileName) break;
    if (
      item.consumerFileName === provenance.consumerFileName &&
      item.moduleSpecifier === provenance.moduleSpecifier
    )
      return;
  }
  entries.push(provenance);
}

export function getImplementationFileName(
  declarationFileName: string
): string | undefined {
  const match = /\.d\.(ts|mts|cts)$/.exec(declarationFileName);
  if (!match) {
    return undefined;
  }
  const extension = {ts: '.js', mts: '.mjs', cts: '.cjs'}[match[1]];
  return `${declarationFileName.slice(0, -match[0].length)}${extension}`;
}

async function resolveModuleDeclaration(
  project: Project,
  specifier: ModuleSpecifier
): Promise<SourceFile | ModuleDeclaration | undefined> {
  const symbol = await project.checker.getSymbolAtLocation(specifier.node);
  let ambient: ModuleDeclaration | undefined;
  for (const declaration of symbol?.declarations ?? []) {
    const node = await declaration.resolve();
    if (node && isSourceFile(node)) {
      return node;
    }

    if (node && isModuleDeclaration(node) && isStringLiteral(node.name)) {
      ambient = node;
    }
  }

  return ambient;
}

function normalizeFiles(fileNames: readonly string[]): string[] {
  return [...new Set(fileNames.map(normalizeFileName))];
}

function normalizeFileName(fileName: string): string {
  return resolve(fileName);
}

/** Replay verified import syntax. Only a checker fallback needs the current AST node. */
function verifiedSpecifiers(
  file: SourceFile,
  previous: ModuleRecord
): ModuleSpecifier[] {
  let nodes: ModuleSpecifier[] | undefined;
  return previous.dependencies.map((edge, index) => ({
    text: edge.moduleSpecifier,
    sideEffectOnly: edge.sideEffectOnly,
    resolutionMode: edge.resolutionMode,
    get node() {
      nodes ??= getModuleSpecifiers(file);
      return nodes[index].node;
    },
  }));
}

const syntax = new WeakMap<SourceFile, ModuleSpecifier[]>();

export function getModuleSpecifiers(sourceFile: SourceFile): ModuleSpecifier[] {
  const known = syntax.get(sourceFile);
  if (known) return known;
  const specifiers: ModuleSpecifier[] = [];
  const addStringSpecifier = (
    node: Node | undefined,
    resolutionMode: ResolutionMode
  ): void => {
    if (node !== undefined && isStringLiteralLikeNode(node)) {
      const usage = node.parent;
      const sideEffectOnly =
        !!usage &&
        ((isImportDeclaration(usage) && !usage.importClause) ||
          (isCallExpression(usage) &&
            usage.expression.kind === SyntaxKind.ImportKeyword &&
            (isExpressionStatement(usage.parent) ||
              isVoidExpression(usage.parent))));
      specifiers.push({text: node.text, resolutionMode, node, sideEffectOnly});
    }
  };

  const visit = (node: Node): void => {
    if (
      isImportDeclaration(node) ||
      (isExportDeclaration(node) && node.moduleSpecifier !== undefined)
    ) {
      addStringSpecifier(node.moduleSpecifier, ModuleKind.ESNext);
    } else if (
      isImportEqualsDeclaration(node) &&
      isExternalModuleReference(node.moduleReference)
    ) {
      addStringSpecifier(node.moduleReference.expression, ModuleKind.CommonJS);
    } else if (isImportTypeNode(node) && isLiteralTypeNode(node.argument)) {
      addStringSpecifier(node.argument.literal, ModuleKind.ESNext);
    } else if (isCallExpression(node)) {
      const isRequire =
        isIdentifier(node.expression) && node.expression.text === 'require';
      const isDynamicImport = node.expression.kind === SyntaxKind.ImportKeyword;

      if (isRequire || isDynamicImport) {
        addStringSpecifier(
          node.arguments[0],
          isRequire ? ModuleKind.CommonJS : ModuleKind.ESNext
        );
      }
    }

    node.forEachChild(visit);
  };

  visit(sourceFile);
  syntax.set(sourceFile, specifiers);
  return specifiers;
}
