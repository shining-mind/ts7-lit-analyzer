import {isDeepStrictEqual} from 'node:util';
import {readProgramSource, readProgramMetadata} from '../work.js';
import {graphUpdate, projectGraph} from '../graph/observed.js';
import {lookup, outgoing} from '../graph/lookup.js';
import {declarationLeaves} from './declaration-leaves.js';
import {Recovery} from '../recovery/recovery.js';
import {augmentation} from './source-effects.js';
import {randomUUID} from 'node:crypto';
import {suppliedSourceNames, type ProjectContext} from './project-context.js';
import {ModuleResolutionKind, type API} from 'typescript/async';

import {mapInBatches} from '../batches.js';
import type {DiscoveryOperationOptions, ProjectIdentity} from '../contracts.js';
import {
  buildModuleGraph,
  type ModuleGraph,
  type ProjectSnapshot,
} from '../graph/module-graph.js';
import {
  createSnapshotServices,
  type SnapshotServices,
} from '../semantics/index.js';
import type {SessionConfiguration} from './configuration.js';
import {assertNotCancelled} from './operations.js';

import {ReferenceInputs} from './reference-inputs.js';
import {methodTemplateEdit} from '../templates/method-edit.js';
import {implementationEdit} from './implementation-edit.js';

export interface DiscoverySnapshot extends ProjectSnapshot, SnapshotServices {
  recovery: Recovery;
  graph: ModuleGraph;
  indexGraph?: ModuleGraph | undefined;
  snapshotId: string;
  sourceFiles: ReadonlySet<string>;
  observedFallbacks?: number;
  references?: ReferenceInputs | undefined;
}

export interface SnapshotBuildOptions {
  observed?: {
    added: readonly string[];
    removed: readonly string[];
    usage: ReadonlyMap<string, readonly string[]>;
  };
  metadataOverlays?: ReadonlyMap<string, string>;
  graphRoots: readonly string[];
  reconcileScope?: boolean;
  initial?: ProjectSnapshot;
  validateSourceFiles?: readonly string[];
  indexGraphRoots?: readonly string[];
  overlays: ReadonlyMap<string, string>;
  retainProgramRoots?: readonly string[];
  operation?: DiscoveryOperationOptions;
  previous?: {
    snapshot: DiscoverySnapshot;
    changedFiles: readonly string[];
  };
}

/**
 * Constructs program snapshots and the derived module graph. The program can
 * stay project-wide while the graph is seeded from a narrower scope; snapshot
 * updates reuse the previous native snapshot as their base.
 */
export class SnapshotFactory {
  private readonly context: ProjectContext;
  private readonly api: API<boolean>;
  private readonly configuration: SessionConfiguration;
  private readonly project: ProjectIdentity;
  private readonly collectModuleResolutionFallbackCount: boolean;

  constructor(
    api: API<boolean>,
    context: ProjectContext,
    configuration: SessionConfiguration,
    project: ProjectIdentity,
    collectModuleResolutionFallbackCount: boolean
  ) {
    this.api = api;
    this.context = context;
    this.configuration = configuration;
    this.project = project;
    this.collectModuleResolutionFallbackCount =
      collectModuleResolutionFallbackCount;
  }

  async createInitialProgram(
    overlays: ReadonlyMap<string, string>
  ): Promise<ProjectSnapshot> {
    return this.createProgramSnapshot(this.configuration.roots, overlays);
  }

  /** Only called after a canonical local edit has been verified. */
  reuse(
    initial: ProjectSnapshot,
    previous: DiscoverySnapshot
  ): DiscoverySnapshot {
    const snapshotId = 'snapshot-' + randomUUID();
    return {
      snapshot: initial.snapshot,
      project: initial.project,
      graph: previous.graph,
      ...(this.collectModuleResolutionFallbackCount && {observedFallbacks: 0}),
      indexGraph: previous.indexGraph,
      recovery: previous.recovery,
      references: previous.references,
      sourceFiles: previous.sourceFiles,
      snapshotId,
      ...createSnapshotServices({
        program: initial.project.program,
        project: this.project,
        snapshotId,
      }),
    };
  }

  async build(options: SnapshotBuildOptions): Promise<DiscoverySnapshot> {
    assertNotCancelled(options.operation);
    // Reuse dependency resolutions, but never promote a previously scoped
    // import to a root before checking its current reachability.
    const initialProgramRoots =
      !options.initial && options.previous && !options.reconcileScope
        ? [
            ...new Set([
              ...this.configuration.roots,
              ...options.previous.snapshot.graph.modules.map(
                (module) => module.fileName
              ),
            ]),
          ]
        : this.configuration.roots;
    const initial =
      options.initial ??
      (await this.createProgramSnapshot(
        initialProgramRoots,
        options.overlays,
        options.previous?.snapshot
      ));
    let current: ProjectSnapshot = initial;
    try {
      for (const fileName of options.validateSourceFiles ?? []) {
        assertNotCancelled(options.operation);
        if (fileName.replaceAll('\\', '/').includes('/node_modules/')) {
          throw new Error(
            'Dependency sources are not template-analysis inputs.'
          );
        }

        const sourceFile = await readProgramSource(
          initial.project.program,
          fileName
        );
        if (
          !sourceFile ||
          (await initial.project.program.isSourceFileFromExternalLibrary(
            sourceFile
          )) ||
          (await initial.project.program.isSourceFileDefaultLibrary(sourceFile))
        ) {
          throw new Error('Template analysis requires a project source file.');
        }
      }
      assertNotCancelled(options.operation);
      let graphRoots = options.graphRoots;
      const programFiles = this.context.supplied
        ? new Set(await suppliedSourceNames(initial.project.program))
        : undefined;
      if (options.observed && options.previous && programFiles) {
        const {snapshot: prior, changedFiles} = options.previous;
        const project = prior.indexGraph ?? prior.graph;
        const delta = await buildModuleGraph({
          api: this.api,
          initial,
          programFiles,
          rootFiles: changedFiles,
          previous: {graph: project, changedFiles},
          observedImporters: {
            modules: lookup(project).modules,
            usage: options.observed.usage,
          },
          fileExists: (name) =>
            this.configuration.fileExists(name, options.overlays),
          compilerOptions: this.configuration.compiler,
          collectModuleResolutionFallbackCount:
            this.collectModuleResolutionFallbackCount,
          retire: (snapshot) => this.context.retireTemporary(snapshot),
          reload: () => {
            throw new Error('Cannot expand an observed program.');
          },
        });
        assertNotCancelled(options.operation);
        const replacements = new Map(
          delta.graph.modules.map((record) => [record.fileName, record])
        );
        const current = projectGraph(
          project,
          project,
          replacements,
          delta.graph.moduleResolutionFallbackCount
        );
        const state = this.reuse(initial, prior);
        if (this.collectModuleResolutionFallbackCount)
          state.observedFallbacks =
            delta.graph.moduleResolutionFallbackCount ?? 0;
        state.graph = prior.indexGraph
          ? projectGraph(
              prior.graph,
              project,
              replacements,
              this.collectModuleResolutionFallbackCount ? 0 : undefined
            )
          : current;
        if (prior.indexGraph) state.indexGraph = current;
        if (
          current !== project &&
          !prior.recovery.samePackages(current, project)
        ) {
          state.recovery = this.recovery(
            current,
            options.metadataOverlays ?? options.overlays
          );
        }
        state.sourceFiles = await this.observedSources(
          initial,
          options.observed,
          prior.sourceFiles,
          project,
          current
        );
        const change = graphUpdate(project, current);
        if (change && prior.references) {
          state.references = await prior.references.update(
            initial.project.program,
            change.added,
            change.removed,
            options.observed.removed,
            options.operation
          );
        }
        return state;
      }
      if (options.reconcileScope) {
        const included =
          programFiles ??
          new Set<string>(await initial.project.program.getSourceFileNames());
        graphRoots = graphRoots.filter((fileName) => included.has(fileName));
      }

      // For a supplied successor, verify project edges once before deriving
      // the narrower consumer graph from the same authoritative program.
      let verified: ModuleGraph | undefined;
      if (programFiles && options.previous && options.indexGraphRoots) {
        const {snapshot, changedFiles} = options.previous;
        const project = await buildModuleGraph({
          api: this.api,
          includeImplementation: (path) =>
            programFiles?.has(path) ?? this.configuration.isVirtualFile(path),
          programFiles,
          initial,
          rootFiles: options.indexGraphRoots,
          compilerOptions: this.configuration.compiler,
          collectModuleResolutionFallbackCount:
            this.collectModuleResolutionFallbackCount,
          retire: (snapshot) => this.context.retireTemporary(snapshot),
          fileExists: (name) =>
            this.configuration.fileExists(name, options.overlays),
          reload: (roots, base) =>
            this.createProgramSnapshot(
              roots,
              options.overlays,
              base,
              initial.leaves
            ),
          previous: {
            graph: snapshot.indexGraph ?? snapshot.graph,
            changedFiles,
          },
          verifyResolutions: true,
        });
        verified = project.graph;
        assertNotCancelled(options.operation);
      }
      const built = await buildModuleGraph({
        api: this.api,
        includeImplementation: (path) =>
          programFiles?.has(path) ?? this.configuration.isVirtualFile(path),
        programFiles,
        retire: (snapshot) => this.context.retireTemporary(snapshot),
        initial,
        rootFiles: graphRoots,
        initialProgramRoots,
        ...(options.retainProgramRoots
          ? {retainProgramRoots: options.retainProgramRoots}
          : {}),
        compilerOptions: this.configuration.compiler,
        collectModuleResolutionFallbackCount:
          this.collectModuleResolutionFallbackCount,
        fileExists: (fileName) =>
          this.configuration.fileExists(fileName, options.overlays),
        reload: (rootFiles, base) =>
          this.createProgramSnapshot(
            rootFiles,
            options.overlays,
            base,
            initial.leaves
          ),
        ...(options.previous
          ? {
              previous: {
                graph: verified ?? options.previous.snapshot.graph,
                changedFiles: verified ? [] : options.previous.changedFiles,
              },
            }
          : {}),
      });
      current = built;
      assertNotCancelled(options.operation);
      let final = built;
      let indexGraph = verified;
      // If the active roots already match the project in order, the closure,
      // provenance and resolution failures are identical.
      if (
        !verified &&
        options.indexGraphRoots &&
        (options.indexGraphRoots.length !== built.graph.rootFiles.length ||
          options.indexGraphRoots.some(
            (root, index) => root !== built.graph.rootFiles[index]
          ))
      ) {
        // The index needs the project-wide resolution closure, including
        // dependencies reached only from out-of-scope roots. This graph carries
        // edges and provenance only; member collection stays scoped.
        const indexPrevious = options.previous
          ? {
              graph:
                options.previous.snapshot.indexGraph ??
                options.previous.snapshot.graph,
              changedFiles: options.previous.changedFiles,
            }
          : {graph: built.graph, changedFiles: [] as readonly string[]};
        const indexProgramRoots = new Set(options.indexGraphRoots);
        for (const module of built.graph.modules) {
          indexProgramRoots.add(module.fileName);
        }

        const projectBuilt = await buildModuleGraph({
          api: this.api,
          includeImplementation: (path) =>
            programFiles?.has(path) ?? this.configuration.isVirtualFile(path),
          programFiles,
          retire: (snapshot) => this.context.retireTemporary(snapshot),
          initial: built,
          rootFiles: options.indexGraphRoots,
          initialProgramRoots: [...indexProgramRoots],
          ...(options.retainProgramRoots
            ? {retainProgramRoots: options.retainProgramRoots}
            : {}),
          compilerOptions: this.configuration.compiler,
          collectModuleResolutionFallbackCount:
            this.collectModuleResolutionFallbackCount,
          fileExists: (fileName) =>
            this.configuration.fileExists(fileName, options.overlays),
          reload: (rootFiles, base) =>
            this.createProgramSnapshot(
              rootFiles,
              options.overlays,
              base,
              initial.leaves
            ),
          previous: indexPrevious,
        });
        current = projectBuilt;
        indexGraph = projectBuilt.graph;
        final = {
          ...built,
          snapshot: projectBuilt.snapshot,
          project: projectBuilt.project,
        };
      }
      assertNotCancelled(options.operation);
      const snapshotId = `snapshot-${programFiles ? randomUUID() : final.snapshot.id}`;
      const prior = options.previous?.snapshot.recovery;
      const overlays = options.metadataOverlays ?? options.overlays;
      const recovery =
        prior &&
        !programFiles &&
        prior.compatible(
          indexGraph ?? built.graph,
          options.previous!.changedFiles,
          overlays
        ) &&
        (await this.canRetainTypes(options.previous!, final))
          ? prior
          : this.recovery(indexGraph ?? built.graph, overlays);
      return {
        ...final,
        graph: built.graph,
        recovery,
        indexGraph,
        snapshotId,
        ...createSnapshotServices({
          program: final.project.program,
          project: this.project,
          snapshotId,
        }),
        sourceFiles: await this.sourceFiles(final),
      };
    } catch (error) {
      if (!options.initial || current !== initial) {
        await this.context.retireTemporary(current.snapshot);
      }
      throw error;
    }
  }

  // Standalone updates have no editor observation or SourceEffects index.
  // A changed module can feed an unchanged augmentation through an import.
  private async canRetainTypes(
    {snapshot, changedFiles}: NonNullable<SnapshotBuildOptions['previous']>,
    candidate: ProjectSnapshot
  ) {
    if (!changedFiles.length || !snapshot.recovery.dependsOnChecker())
      return true;
    const changes = new Set<string>();
    const before = snapshot.project.program;
    const after = candidate.project.program;
    for (const file of changedFiles) {
      const prior = await readProgramSource(before, file);
      const current = await readProgramSource(after, file);
      if (!prior || !current) return false;
      if (
        prior.text === current.text ||
        methodTemplateEdit(prior, current) ||
        implementationEdit(prior, current)
      )
        continue;
      if (augmentation(prior) || augmentation(current)) return false;
      changes.add(file);
    }
    if (!changes.size) return true;
    const graph = snapshot.indexGraph ?? snapshot.graph;
    const affected = lookup(graph).affected(changes, 'all');
    if (snapshot.recovery.dependsOnChecker(affected)) return false;
    for (const file of affected) {
      if (changes.has(file)) continue;
      const source = await readProgramSource(after, file);
      if (!source || augmentation(source)) return false;
    }
    // A triple-slash reference can consume the changed exported type
    // and augment the base without an edge in the discovery closure.
    const oldReferences = await ReferenceInputs.collect(before, graph);
    if (oldReferences.affected(affected)) return false;
    const references = await ReferenceInputs.collect(after, graph);
    return (
      !references.affected(affected) &&
      isDeepStrictEqual(oldReferences.writers, references.writers) &&
      oldReferences.redirectedTo(references).next().done === true
    );
  }
  recovery(graph: ModuleGraph, overlays: ReadonlyMap<string, string>) {
    return new Recovery(
      this.api,
      graph,
      this.configuration.metadata ?? {},
      overlays,
      [
        ...(this.configuration.compiler.moduleResolution ===
        ModuleResolutionKind.Bundler
          ? []
          : ['node']),
        ...(this.configuration.compiler.customConditions ?? []),
      ]
    );
  }

  async sourceFiles(snapshot: ProjectSnapshot): Promise<ReadonlySet<string>> {
    const {program} = snapshot.project;
    const names = this.context.supplied
      ? await suppliedSourceNames(program)
      : await program.getSourceFileNames();
    const sources = new Set<string>();
    await this.checkMembership(snapshot, names, sources);
    return sources;
  }

  private async observedSources(
    snapshot: ProjectSnapshot,
    observed: NonNullable<SnapshotBuildOptions['observed']>,
    previous: ReadonlySet<string>,
    before: ModuleGraph,
    after: ModuleGraph
  ) {
    const candidates = new Set(observed.added);
    const prior = lookup(before);
    const current = lookup(after);
    const update = graphUpdate(before, after);
    for (const target of update?.rerouted ?? []) {
      if (
        !prior.modules.has(target) ||
        !current.modules.has(target) ||
        !current.parents.has(target)
      )
        continue;
      // Switching from a relative path to a linked package (or losing
      // the only local path) can change classification without changing
      // a single file name. Pure project-to-project edges need no read.
      for (const graph of [prior, current]) {
        const incoming = graph.incoming.get(target);
        if (
          incoming &&
          [...incoming].some(
            ([file, edges]) =>
              !previous.has(file) ||
              edges.some(
                (edge) =>
                  edge.externalLibrary ||
                  edge.consumerFileName !== edge.resolvedFileName
              )
          )
        ) {
          candidates.add(target);
          break;
        }
      }
    }
    if (!candidates.size && !observed.removed.length) return previous;
    const sources = new Set(previous);
    for (const file of observed.removed) sources.delete(file);
    const checked = new Set<string>();
    while (candidates.size) {
      const files = [...candidates];
      candidates.clear();
      await this.checkMembership(snapshot, files, sources);
      for (const file of files) checked.add(file);
      for (const file of files) {
        if (previous.has(file) === sources.has(file)) continue;
        const record = current.modules.get(file);
        if (!record) continue;
        for (const target of outgoing(record).keys()) {
          if (!checked.has(target) && current.parents.has(target))
            candidates.add(target);
        }
      }
    }
    return sources;
  }

  private async checkMembership(
    snapshot: ProjectSnapshot,
    files: readonly string[],
    sources: Set<string>
  ) {
    const candidates = files.filter(
      (name) => !name.replaceAll('\\', '/').includes('/node_modules/')
    );
    const included = await mapInBatches(candidates, 256, async (name) => {
      const metadata = await readProgramMetadata(
        snapshot.project.program,
        name
      );
      return (
        metadata &&
        !metadata.isDefaultLibrary &&
        !metadata.isFromExternalLibrary
      );
    });
    for (const [i, file] of candidates.entries()) {
      if (included[i]) sources.add(file);
      else sources.delete(file);
    }
  }

  private async createProgramSnapshot(
    rootFiles: readonly string[],
    overlays: ReadonlyMap<string, string>,
    base?: ProjectSnapshot,
    leaves: ReadonlyMap<string, string> = declarationLeaves(
      overlays.size ? [] : this.configuration.declarationCandidates
    )
  ): Promise<ProjectSnapshot> {
    const params = {
      fileSystem: this.configuration.createFileSystem(overlays, leaves),
      createPrograms: [
        {
          rootFiles,
          compilerOptions: this.configuration.compiler,
          options: {projectReferences: this.configuration.references},
        },
      ],
    };
    const snapshot = await this.context.createSnapshot(params, base?.snapshot);
    const program = snapshot.operation.createdPrograms?.[0];
    if (program === undefined) {
      await snapshot.dispose();
      throw new Error('TypeScript did not create the discovery program.');
    }
    return {snapshot, project: program.getProject(), leaves};
  }
}
