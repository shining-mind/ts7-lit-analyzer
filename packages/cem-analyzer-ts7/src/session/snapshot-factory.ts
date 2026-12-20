import {declarationLeaves} from './declaration-leaves.js';
import {Recovery} from '../recovery/recovery.js';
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

export interface DiscoverySnapshot extends ProjectSnapshot, SnapshotServices {
  recovery: Recovery;
  graph: ModuleGraph;
  indexGraph?: ModuleGraph | undefined;
  snapshotId: string;
  sourceFiles: ReadonlySet<string>;
}

export interface SnapshotBuildOptions {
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

  async build(options: SnapshotBuildOptions): Promise<DiscoverySnapshot> {
    assertNotCancelled(options.operation);
    // Reuse dependency resolutions, but never promote a previously scoped
    // import to a root before checking its current reachability.
    const initialProgramRoots =
      options.previous && !options.reconcileScope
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

        const sourceFile =
          await initial.project.program.getSourceFile(fileName);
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
        )
          ? prior
          : new Recovery(
              this.api,
              indexGraph ?? built.graph,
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

  async sourceFiles(snapshot: ProjectSnapshot): Promise<ReadonlySet<string>> {
    const {program} = snapshot.project;
    const names = this.context.supplied
      ? await suppliedSourceNames(program)
      : await program.getSourceFileNames();
    const candidates = names.filter(
      (name) => !name.replaceAll('\\', '/').includes('/node_modules/')
    );

    const included = await mapInBatches(candidates, 256, async (name) => {
      const metadata = await program.getSourceFileMetadata(name);
      return (
        metadata &&
        !metadata.isDefaultLibrary &&
        !metadata.isFromExternalLibrary
      );
    });

    return new Set(candidates.filter((_, index) => included[index]));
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
