import {dirname, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

import {
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isModuleDeclaration,
  isSourceFile,
  isStringLiteral,
  isStringLiteralLikeNode,
  SyntaxKind,
  type ModuleDeclaration,
  type Node,
  type SourceFile,
  type StringLiteralLikeNode,
} from 'typescript/ast';
import {
  ModuleKind,
  type API,
  type ModuleResolver,
  type Project,
  type RawCompilerOptions,
  type ResolutionMode,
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
  implementationFileName?: string;
  consumerFileName?: string;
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
  dependencies: readonly ModuleDependency[];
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
  resolutionMode: ResolutionMode | undefined;
  node: StringLiteralLikeNode;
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
  try {
    const rootFiles = normalizeFiles(options.rootFiles);
    const includedRoots = new Set(
      normalizeFiles(options.initialProgramRoots ?? rootFiles)
    );
    const changedFiles = new Set(
      (options.previous?.changedFiles ?? []).map(normalizeFileName)
    );
    const previousModules = new Map(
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
          !canReuseModuleResolutions(previous, changedFiles)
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

      const sources = await mapInBatches(fresh, 64, async (fileName) => {
        if (current.leaves?.has(fileName)) {
          return {
            fileName,
            sourceFile: undefined,
            dependencies: [] as ModuleDependency[],
          };
        }
        const sourceFile =
          await current.project.program.getSourceFile(fileName);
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
        const specifiers = previous
          ? verifiedSpecifiers(source.sourceFile, previous)
          : getModuleSpecifiers(source.sourceFile);

        const input = {sourceFile, dependencies};
        return specifiers.map((specifier) => ({source: input, specifier}));
      });

      // The resolver is directory-based. Only coalesce identical inputs
      // within this native snapshot. Checker fallbacks remain file-specific.
      const resolutions = new Map<
        string,
        ReturnType<ModuleResolver['resolveModuleName']>
      >();
      const dependencies = await mapInBatches(
        lookups,
        128,
        async ({source, specifier}) => {
          // NodeNext can resolve a static import in a CommonJS consumer through require.
          if (
            !specifier.text.startsWith('.') &&
            !specifier.text.startsWith('/') &&
            specifier.resolutionMode === ModuleKind.ESNext &&
            (!source.sourceFile.isDeclarationFile ||
              (specifier.node.parent &&
                isImportDeclaration(specifier.node.parent) &&
                specifier.node.parent.importClause &&
                specifier.node.parent.importClause.phaseModifier !==
                  SyntaxKind.TypeKeyword))
          ) {
            const mode = await current.project.program.getModeForUsageLocation(
              source.sourceFile.fileName,
              specifier.node
            );
            if (mode === ModuleKind.CommonJS) specifier.resolutionMode = mode;
          }
          let directoryResult;
          if (resolver) {
            const directory = dirname(source.sourceFile.fileName);
            const key = JSON.stringify([
              directory,
              specifier.text,
              specifier.resolutionMode,
            ]);
            let resolution = resolutions.get(key);
            if (!resolution) {
              resolution = resolver.resolveModuleName(
                specifier.text,
                directory,
                specifier.resolutionMode,
                {snapshot: current.snapshot}
              );
              resolutions.set(key, resolution);
            }
            directoryResult = await resolution;
          }
          const resolved =
            directoryResult?.resolvedModule ??
            (await current.project.program.getResolvedModule(
              source.sourceFile.fileName,
              specifier.text,
              specifier.resolutionMode ?? ModuleKind.None
            ));
          const dependency: ModuleDependency = {
            moduleSpecifier: specifier.text,
            resolutionMode: specifier.resolutionMode,
          };
          if (
            specifier.resolutionMode === ModuleKind.CommonJS &&
            /^\.{1,2}(?:[/\\]|$)/.test(specifier.text)
          ) {
            dependency.directoryManifest = resolve(
              dirname(source.sourceFile.fileName),
              specifier.text,
              'package.json'
            );
          }
          let resolvedFileName = resolved
            ? normalizeFileName(resolved.resolvedFileName)
            : undefined;
          if (!resolvedFileName || !inProgram(resolvedFileName)) {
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

          dependency.resolvedFileName = resolvedFileName;
          dependency.consumerFileName =
            resolved?.originalPath ?? resolvedFileName;
          if (resolved?.packageId) {
            dependency.packageName = resolved.packageId.name;
            dependency.packageVersion = resolved.packageId.version;
          }

          if (
            resolved?.packageId ||
            resolved?.isExternalLibraryImport ||
            (!specifier.text.startsWith('.') &&
              resolvedFileName.includes('/node_modules/'))
          ) {
            const inputs = findPackageManifests(
              [resolvedFileName, dependency.consumerFileName],
              fileExists
            );
            if (inputs.length) dependency.resolutionInputs = inputs;
          }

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
          const {fileName: canonical, dependencies} = sources[cursor++];
          const hint =
            packageHints.get(fileName) ??
            (options.programFiles ? undefined : previous);
          // Keep the verified edges themselves, including target and package
          // metadata. Reachability and provenance always belong to this graph.
          const prior = previous?.dependencies;
          modules.set(fileName, {
            fileName: canonical,
            ...(hint?.packageName ? {packageName: hint.packageName} : {}),
            ...(hint?.packageVersion
              ? {packageVersion: hint.packageVersion}
              : {}),
            provenance: [],
            dependencies:
              prior &&
              options.verifyResolutions &&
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
                  provenance: [],
                }
              : {...previous!, provenance: []}
          );
        }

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

function findPackageManifests(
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

function dependencyFiles(dependency: ModuleDependency): string[] {
  return [
    dependency.resolvedFileName,
    dependency.implementationFileName,
  ].filter((fileName): fileName is string => fileName !== undefined);
}

/**
 * A failed resolution can erase a target and its entire dependency chain.
 * Recover only paths behind imports that are still present but unresolved.
 * Removed and redirected imports no longer require their previous targets.
 */
export function requiredModuleFiles(
  graph: ModuleGraph,
  previous?: ModuleGraph
): ReadonlySet<string> {
  const required = new Set(graph.modules.map((module) => module.fileName));
  if (!previous || !graph.unresolvedModules.length) return required;

  const old = new Map(
    previous.modules.map((module) => [module.fileName, module])
  );
  const pending = new Set<string>();
  for (const {fileName, moduleSpecifier} of graph.unresolvedModules) {
    for (const edge of old.get(fileName)?.dependencies ?? []) {
      if (edge.moduleSpecifier === moduleSpecifier) {
        for (const target of dependencyFiles(edge)) pending.add(target);
      }
    }
  }

  for (const file of pending) {
    if (required.has(file)) continue;
    required.add(file);
    for (const edge of old.get(file)?.dependencies ?? []) {
      for (const target of dependencyFiles(edge)) pending.add(target);
    }
  }
  return required;
}

function addProvenance(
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

function addUniqueProvenance(
  module: ModuleRecord,
  provenance: ModuleProvenance
): void {
  if (
    !module.provenance.some(
      (item) =>
        item.consumerFileName === provenance.consumerFileName &&
        item.moduleSpecifier === provenance.moduleSpecifier &&
        item.importerFileName === provenance.importerFileName
    )
  ) {
    module.provenance.push(provenance);
  }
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
    resolutionMode: edge.resolutionMode,
    get node() {
      nodes ??= getModuleSpecifiers(file);
      return nodes[index].node;
    },
  }));
}

export function getModuleSpecifiers(sourceFile: SourceFile): ModuleSpecifier[] {
  const specifiers: ModuleSpecifier[] = [];
  const addStringSpecifier = (
    node: Node | undefined,
    resolutionMode: ResolutionMode
  ): void => {
    if (node !== undefined && isStringLiteralLikeNode(node)) {
      specifiers.push({text: node.text, resolutionMode, node});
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
  return specifiers;
}
