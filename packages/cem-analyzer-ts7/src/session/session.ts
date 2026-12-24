import {randomUUID} from 'node:crypto';
import {basename, resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

import {API} from 'typescript/async';

import {FragmentIndex} from '../registry/fragments.js';
import {readProgramSource, countWork} from '../work.js';
import {lookup, requiredModule} from '../graph/lookup.js';
import {Contributions} from './contributions.js';
import {prepareProgramUpdate} from './program-update.js';
import type {SessionState} from './state.js';
import {mapInBatches} from '../batches.js';
import {ComponentRegistry} from '../registry/component-registry.js';
import type {
  DiscoveryOperationOptions,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryScopeOptions,
  DiscoveryTimingInfo,
  MemberTypeQuery,
  ProjectIdentity,
  SemanticReference,
  SourceOverlay,
  SourceRange,
  TaggedTemplateRecord,
  WebComponentRecord,
} from '../contracts.js';
import {
  applySuperclassProvenance,
  applyConsumerExports,
  collectConsumerProvenance,
  createDiscoveryResult,
  getPackageIdentity,
  unresolvedModuleIssue,
} from '../discovery/discovery.js';
import {BaseDocumentationCache} from '../discovery/base-documentation-cache.js';
import {InitialProgramCache} from './initial-program.js';
import type {MaterializedReference} from '../semantics/member-types.js';
import {LazyQueryTracker} from './lazy-queries.js';
import {OperationQueue} from './operation-queue.js';
import {
  createMetadataContext,
  mergeComponentMetadata,
} from '../discovery/metadata.js';
import {
  getAffectedModuleFiles,
  manifestChanges,
  reuseRuntimeResolutions,
  type ProjectSnapshot,
} from '../graph/module-graph.js';
import {RegistrationIndex} from '../registry/registration-index.js';
import {SessionConfiguration} from './configuration.js';
import {SnapshotFactory} from './snapshot-factory.js';
import {ProjectContext, type SuppliedProgram} from './project-context.js';
import {mixedMembers} from './member-order.js';
import {
  directlyReferenced,
  resolutionFiles,
  verifyResolutions,
} from './resolution-inputs.js';
import {SnapshotRetention} from './snapshot-retention.js';
import {
  assertEnrichmentCurrent,
  assertNotCancelled,
  needsSuccessor,
} from './operations.js';
import {extractTaggedTemplates as extractRecords} from '../templates/index.js';
import {metadataDocuments} from '../recovery/artifacts.js';
import {collectFrameworkMetadata} from '../strategies/index.js';

export type {
  ConsumerDiscoveryOptions,
  DiscoveryOperationOptions,
  DiscoveryOptions,
  DiscoveryTimingInfo,
  StandaloneDiscoveryOptions,
  VirtualSymlink,
} from '../contracts.js';

export interface DiscoverySession {
  collect(options?: DiscoveryOperationOptions): Promise<DiscoveryResult>;
  update(
    overlays: readonly SourceOverlay[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult>;
  removeOverlays(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult>;
  getTypeAtPosition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined>;
  getTypeAtRange(
    fileName: string,
    range: SourceRange,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined>;
  isProjectSourceFile(fileName: string): boolean;
  validateProjectSourceFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean>;
  extractTaggedTemplates(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TaggedTemplateRecord[]>;
  getTypeText(
    reference: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<string>;
  isAssignable(
    source: SemanticReference,
    target: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<boolean>;
  getTimingInfo(): Promise<DiscoveryTimingInfo>;
  resetTimingInfo(): Promise<void>;
  dispose(): Promise<void>;
}

export interface LazyDiscoverySession extends DiscoverySession {
  collectScope(
    files: readonly string[],
    options?: DiscoveryScopeOptions
  ): Promise<DiscoveryResult>;
  enrich(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult>;
  getMemberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined>;
  getMemberWriteType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined>;
  materializeTypes(
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult>;
}

export async function createDiscoverySession(
  options: DiscoveryOptions & {eagerness: 'lazy'}
): Promise<LazyDiscoverySession>;
export async function createDiscoverySession(
  options: DiscoveryOptions
): Promise<DiscoverySession>;
export async function createDiscoverySession(
  options: DiscoveryOptions
): Promise<DiscoverySession> {
  validateOptions(options);
  const currentDirectory = resolve(options.currentDirectory ?? process.cwd());
  const api = new API({
    cwd: currentDirectory,
    runExternalCode: false,
    collectTiming: options.collectTiming ?? false,
  });
  return openSession(
    options,
    new ProjectContext(api, options.retentionBound),
    true
  );
}

/** Attach discovery to a caller-owned context. Disposal only detaches discovery. */
export function createEmbeddedDiscovery(
  options: DiscoveryOptions & {eagerness: 'lazy'},
  context: ProjectContext
): Promise<LazyDiscoverySession>;
export function createEmbeddedDiscovery(
  options: DiscoveryOptions,
  context: ProjectContext
): Promise<DiscoverySession>;
export async function createEmbeddedDiscovery(
  options: DiscoveryOptions,
  context: ProjectContext
): Promise<DiscoverySession> {
  validateOptions(options);
  return openSession(options, context, false);
}

function validateOptions(options: DiscoveryOptions): void {
  if (
    options.retentionBound !== undefined &&
    (!Number.isInteger(options.retentionBound) || options.retentionBound < 0)
  ) {
    throw new Error('retentionBound must be a non-negative integer.');
  }
}

async function openSession(
  options: DiscoveryOptions,
  context: ProjectContext,
  ownsContext: boolean
): Promise<DiscoverySession> {
  const session = new DiscoverySessionImpl(context, options, ownsContext);
  try {
    await session.initialize();
    return session;
  } catch (error) {
    await session.dispose();
    throw error;
  }
}

/** Coordinates discovery work on a self-managed or borrowed project context. */
class DiscoverySessionImpl implements LazyDiscoverySession {
  private readonly context: ProjectContext;
  private readonly ownsContext: boolean;
  private readonly api: API<boolean>;
  private readonly project: ProjectIdentity;
  private readonly lazy: boolean;
  private collectTiming: boolean;
  private configuration: SessionConfiguration;
  private snapshots: SnapshotFactory;
  private registry: ComponentRegistry;
  private readonly retention: SnapshotRetention;
  private readonly lazyQueries = new LazyQueryTracker();
  private baseDocumentationCache = new BaseDocumentationCache();
  private readonly overlays: Map<string, string>;
  private readonly initialPrograms: InitialProgramCache;
  private readonly initialScopeQueue = new OperationQueue();
  private readonly mutationQueue: OperationQueue;
  // Membership belongs to the committed overlay, even if its native program
  // was retired while preparing a change that was subsequently cancelled.
  private validatedSourceFiles: ReadonlySet<string> | undefined;
  private state: SessionState | undefined;
  private generation = 1;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;

  constructor(
    context: ProjectContext,
    options: DiscoveryOptions,
    ownsContext: boolean
  ) {
    const currentDirectory = resolve(options.currentDirectory ?? process.cwd());
    this.context = context;
    this.initialPrograms = new InitialProgramCache((snapshot) =>
      context.retireTemporary(snapshot)
    );
    this.ownsContext = ownsContext;
    this.api = context.attach(
      () => this.dispose(),
      (candidate, options) => this.adopt(candidate, options)
    );
    this.mutationQueue = context.mutations;
    this.overlays = context.overlays;
    this.lazy = options.eagerness === 'lazy';
    this.collectTiming = options.collectTiming ?? false;
    this.project = {
      id: randomUUID(),
      currentDirectory,
      ...(options.mode === 'consumer'
        ? {configFileName: resolve(currentDirectory, options.configFileName)}
        : {}),
    };
    this.configuration = new SessionConfiguration(options, currentDirectory);
    this.snapshots = new SnapshotFactory(
      this.api,
      context,
      this.configuration,
      this.project,
      this.collectTiming
    );
    this.registry = new ComponentRegistry(this.project);
    this.retention = context.retention;
    for (const overlay of options.overlays ?? []) {
      this.overlays.set(
        this.configuration.absolutePath(overlay.fileName),
        overlay.text
      );
    }
  }

  initialize(): Promise<void> {
    // Register before the first await so owner shutdown also drains cold opens.
    return this.mutationQueue.run(async () => {
      this.ensureNotDisposed();
      const supplied = this.context.supplied;
      if (supplied) return this.adopt(supplied);
      await this.configuration.read(this.api);
      this.ensureNotDisposed();
      if (this.lazy) return;

      const candidate = await this.buildSnapshot();
      if (this.disposed) {
        await this.context.retireTemporary(candidate.snapshot);
        throw new Error('Discovery session is disposed.');
      }

      this.state = candidate;
      this.context.commit(candidate);
    });
  }

  private async adopt(
    supplied: SuppliedProgram,
    options?: DiscoveryOperationOptions
  ): Promise<void> {
    this.ensureNotDisposed();
    assertNotCancelled(options);
    if (
      !this.lazy ||
      !!supplied.scope.length === !!supplied.indexOnly ||
      this.overlays.size
    ) {
      throw new Error(
        'A supplied program requires a fixed lazy scope or an index-only request without overlays.'
      );
    }
    const previous = this.state;
    const generation = this.generation;
    const {project} = supplied;
    const configuration = await this.configuration.successor(this.api, project);
    const collectTiming = supplied.collectTiming ?? this.collectTiming;
    const snapshots = new SnapshotFactory(
      this.api,
      this.context,
      configuration,
      this.project,
      collectTiming
    );

    const {state, registry, transition} = await prepareProgramUpdate({
      project: this.project,
      registry: this.registry,
      previous,
      supplied,
      configuration,
      snapshots,
      options,
      previousConfiguration: this.configuration,
      overlays: this.overlays,
      timingChanged: collectTiming !== this.collectTiming,
    });

    state.metadataOverlays = metadataDocuments(supplied.metadataOverlays);
    await verifyResolutions(
      this.api,
      configuration.compiler,
      supplied,
      state,
      previous
    );
    const reuseRecovery =
      transition && previous && state.recovery === previous.recovery;
    const result = this.deriveLazyResult(
      state,
      registry,
      reuseRecovery &&
        lookup(state.graph).order === lookup(previous.graph).order
        ? previous.result
        : undefined
    );
    if (reuseRecovery && previous.result?.metadataFiles) {
      result.metadataFiles = previous.result.metadataFiles;
    }

    let needsModule: ((fileName: string) => boolean) | undefined;
    await supplied.validate?.(result, (fileName) => {
      if (state.sourceFiles.has(fileName)) return true;
      needsModule ??= requiredModule(
        state.indexGraph ?? state.graph,
        previous?.indexGraph ?? previous?.graph
      );
      return (
        needsModule(fileName) ||
        registry.requiresSource(fileName) ||
        (!configuration.compiler.noResolve &&
          directlyReferenced(state, fileName, supplied.project.program))
      );
    });

    this.ensureNotDisposed();
    assertNotCancelled(options);
    // A reused recovery can still hold the original document spellings.
    // Revalidate the candidate's open overlays, including an empty set.
    if (!reuseRecovery)
      state.recovery.validate(state.metadataOverlays, () =>
        supplied.metadataChanged?.()
      );
    supplied.assertCurrent?.();
    if (this.state !== previous || generation !== this.generation) {
      throw new Error('The project snapshot was superseded.');
    }
    // No awaits between checking ownership and making the complete pair current.
    this.lazyQueries.registerSuccessors(
      state,
      registry.enrichedIds(transition ? this.registry : undefined)
    );

    // A semantic edit can change the registry without changing any import.
    // Stable watch paths alone do not prove the same resolution routes.
    if (
      reuseRecovery &&
      transition.stableInputs &&
      state.graph === previous.graph &&
      state.indexGraph === previous.indexGraph
    ) {
      reuseRuntimeResolutions(previous.project.program, project.program);
    }

    this.registry = registry;
    this.configuration = configuration;
    this.snapshots = snapshots;
    this.collectTiming = collectTiming;
    this.baseDocumentationCache = new BaseDocumentationCache();
    this.state = state;
    this.generation = result.generation;
    state.result = result;
    this.context.commit(state, result, supplied, transition);
  }

  async collect(options?: DiscoveryOperationOptions): Promise<DiscoveryResult> {
    assertNotCancelled(options);
    if (this.lazy) {
      this.ensureNotDisposed();
      if (this.state === undefined) {
        return this.emptyResult();
      }
      this.state.result ??= this.assembleLazyResult(this.state);
      return this.state.result;
    }
    const state = this.ensureActive();
    if (state.result) {
      return state.result;
    }
    return this.retention.run(state.snapshot, async () => {
      const result = await createDiscoveryResult(
        this.generation,
        state.graph,
        [...this.overlays.keys()],
        state,
        undefined,
        {baseDocumentationCache: this.baseDocumentationCache}
      );

      assertNotCancelled(options);
      state.result = result;
      return result;
    });
  }

  async collectScope(
    files: readonly string[],
    options?: DiscoveryScopeOptions
  ): Promise<DiscoveryResult> {
    this.ensureLazy();
    const collect = () => {
      this.ensureNotDisposed();
      return this.collectScopeCurrent(files, options);
    };
    if (this.state) {
      return this.mutationQueue.run(collect, options);
    }

    // An edit may invalidate a cold builder. Once a scope exists, all
    // replacements of the active snapshot must share the mutation queue.
    return this.initialScopeQueue.run(async () => {
      while (!this.state && this.mutationQueue.pending) {
        await this.mutationQueue.idle();
        assertNotCancelled(options);
      }
      return this.state ? this.mutationQueue.run(collect, options) : collect();
    }, options);
  }

  private async collectScopeCurrent(
    files: readonly string[],
    options?: DiscoveryScopeOptions
  ): Promise<DiscoveryResult> {
    assertNotCancelled(options);
    const scope = new Set(this.registry.activeScope);
    const projectFiles: string[] = [];
    for (const file of files) {
      const fileName = this.configuration.absolutePath(file);
      if (this.isDependencySource(fileName)) {
        if (
          options?.projectSourcesOnly ||
          !this.configuration.isStandaloneRoot(fileName)
        ) {
          throw new Error('Dependency sources are not project scope inputs.');
        }
      } else if (this.state) {
        if (!(await this.includesProjectSource(this.state, fileName))) {
          throw new Error('The requested file must be a project source file.');
        }
        assertNotCancelled(options);
      } else {
        projectFiles.push(fileName);
      }
      scope.add(fileName);
    }

    if (scope.size === 0) {
      return this.emptyResult();
    }
    if (
      this.state !== undefined &&
      scope.size === this.registry.activeScope.size
    ) {
      // A fixed server scope must retain the final generation across consumers.
      if (this.context.supplied && this.state.result) return this.state.result;
      return this.assembleLazyResult(this.state);
    }
    if (this.context.supplied) {
      throw new Error('Changing scope requires a new supplied program.');
    }
    if (this.state === undefined) {
      const lease = this.initialPrograms.acquire(() =>
        this.snapshots.createInitialProgram(new Map(this.overlays))
      );
      let state: SessionState | undefined;
      let reuseInitial = true;

      try {
        const initial = await lease.promise;
        reuseInitial = lease.users === 1;
        state = await this.buildSnapshot({
          scope: [...scope],
          options,
          validateSourceFiles: projectFiles,
          initial: reuseInitial ? initial : undefined,
        });
        state.index = new RegistrationIndex();
        await this.refreshIndex(state);
        assertNotCancelled(options);
        const current = reuseInitial
          ? this.initialPrograms.consume(lease)
          : this.initialPrograms.isCurrent(lease);
        if (!current) {
          throw new Error('The initial discovery snapshot is stale.');
        }

        this.registry.extendScope([...scope]);
        this.state = state;
        this.validatedSourceFiles = undefined;
        return this.assembleLazyResult(state);
      } catch (error) {
        if (state && state !== this.state) {
          if (reuseInitial) {
            this.initialPrograms.transfer(lease);
          }
          await state.snapshot.dispose();
        } else if (!state && reuseInitial) {
          await this.initialPrograms.retire(lease);
        }
        throw error;
      } finally {
        if (!reuseInitial && state && state === this.state) {
          await this.initialPrograms.retire(lease);
        }
        await this.initialPrograms.release(lease);
      }
    }

    const previous = this.state;
    let next: SessionState | undefined;
    let metadataChanged = !previous.recovery.artifacts.current();
    let hasNewModules = false;
    try {
      next = await this.buildSnapshot({previous, scope: [...scope], options});
      metadataChanged ||= !previous.recovery.retainsProof(next.recovery);
      const previousFiles = new Set(
        (previous.indexGraph ?? previous.graph).modules.map(
          (module) => module.fileName
        )
      );
      hasNewModules = (next.indexGraph ?? next.graph).modules.some(
        (module) => !previousFiles.has(module.fileName)
      );
      if (hasNewModules || metadataChanged) {
        hasNewModules = true;
        next.index = new RegistrationIndex();
        await this.refreshIndex(next);
      } else {
        next.index = previous.index;
        next.recovery = previous.recovery;
      }
      assertNotCancelled(options);
    } catch (error) {
      if (next) await next.snapshot.dispose();
      throw error;
    }
    this.registry.extendScope([...scope]);
    if (metadataChanged) {
      this.registry.invalidateAffected(
        new Set(
          [...previous.recovery.owners.values()].map(
            (owner) => owner.fragment.declaration.fileName
          )
        )
      );
    }
    if (hasNewModules) {
      this.registry.retainIndexed(next.index!.ids());
    }
    this.lazyQueries.registerSuccessors(next, this.registry.enrichedIds());
    this.state = next;
    const result = this.assembleLazyResult(next);
    await this.retention.retain(previous.snapshot);
    return result;
  }

  async enrich(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    const run = () => this.enrichCurrent(componentIds, options);
    return this.context.supplied ? this.mutationQueue.run(run, options) : run();
  }

  private async enrichCurrent(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    // Check after queue admission, before an overlapping winner can turn
    // this request into a successful no-op on its own newer view.
    assertEnrichmentCurrent(this.generation, options);
    return this.retention.run(state.snapshot, async () => {
      const requested = [...new Set(componentIds)].filter(
        (id) => !this.registry.getEnriched(id)
      );
      if (!requested.length) {
        if (this.context.supplied && state.result) return state.result;
        return this.assembleLazyResult(state);
      }

      const metadata = {
        recovery: state.recovery,
        snapshotId: state.snapshotId,
        baseDocumentationCache: this.baseDocumentationCache,
      };
      // Only a framework scan needs the complete list of syntax trees.
      // Merging cached fragments reads the selected classes on this lease.
      const context = state.fullFragments
        ? {
            ...metadata,
            program: state.project.program,
            checker: state.project.checker,
            sourceFiles: [],
          }
        : await createMetadataContext(
            state.project.program,
            this.configuration.roots,
            state.indexGraph ?? state.graph,
            metadata
          );
      assertNotCancelled(options);
      // A full scan can discover writes to a class from another module
      // which are absent from the registration-only scan.
      const contributions =
        state.fullFragments || !state.contributions
          ? state.contributions
          : new Contributions();
      if (!state.fullFragments)
        contributions?.effects.record(context.sourceFiles);
      const fullFragments =
        state.fullFragments ??
        new FragmentIndex(
          await collectFrameworkMetadata(
            contributions
              ? {
                  ...context,
                  bindings: contributions.bindings,
                  registrationTarget: contributions.registrationTarget,
                }
              : context
          )
        );
      const modules = lookup(state.indexGraph ?? state.graph).modules;
      const collected = await mapInBatches(requested, 8, async (id) => {
        assertNotCancelled(options);
        this.assertCurrent(state);
        const entry = state.index?.get(id);
        if (!entry) throw new Error(`Component is not indexed: ${id}`);
        countWork('enriched');
        const record = await state.collector.collectClassSemantics(
          entry.declaration,
          false
        );
        if (!record)
          throw new Error(`Cannot collect semantics for component: ${id}`);

        const module = modules.get(record.declarationEvidence.fileName);
        const packageIdentity = module && getPackageIdentity(module);
        if (packageIdentity)
          record.declarationEvidence.package = packageIdentity;
        return record;
      });

      assertNotCancelled(options);
      this.assertCurrent(state);
      await contributions?.effects.refine(
        state.project,
        new Set(collected.map((record) => record.declarationEvidence.fileName))
      );
      const inputs = contributions ? mixedMembers(collected) : undefined;
      const records = await mergeComponentMetadata(
        collected,
        context,
        fullFragments
      );
      for (const record of records) applySuperclassProvenance(record, modules);
      let aliases = state.consumerExports;
      if (aliases) {
        applyConsumerExports(records, aliases);
      } else {
        const index = state.index!;
        const collectedAliases = await collectConsumerProvenance(
          records,
          state.graph.modules,
          state.collector,
          this.context.supplied ? (id) => index.get(id)?.declaration : undefined
        );
        if (this.context.supplied) aliases = collectedAliases;
      }

      assertNotCancelled(options);
      this.assertCurrent(state);
      assertEnrichmentCurrent(this.generation, options);
      // A verified edit keeps the preceding artifact subscriptions. A new
      // scan or an unobserved client still needs a complete disk check.
      if (state.fullFragments && state.observation)
        state.observation.throwIfAborted();
      else state.recovery.validate(state.metadataOverlays);
      state.fullFragments = fullFragments;
      if (contributions) state.contributions = contributions;
      state.consumerExports = aliases;
      for (const record of records) {
        this.registry.setEnriched(
          record,
          inputs?.get(record.declarationEvidence.id)
        );
      }

      return this.assembleLazyResult(state);
    });
  }

  getMemberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    return this.queryMember(componentId, memberName, 'read', options);
  }

  getMemberWriteType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    return this.queryMember(componentId, memberName, 'write', options);
  }

  private async queryMember(
    componentId: string,
    memberName: string,
    access: 'read' | 'write',
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    return this.retention.run(state.snapshot, async () => {
      const record = this.registry.getEnriched(componentId);
      if (!record) {
        return undefined;
      }

      const query = await state.memberTypes.getMemberTypeQuery(
        record.declarationEvidence,
        memberName,
        access
      );

      assertNotCancelled(options);
      this.assertCurrent(state);
      if (query && needsSuccessor(options)) {
        this.lazyQueries.track(
          query.reference,
          record.declarationEvidence,
          memberName,
          access
        );
      }

      return query;
    });
  }

  async materializeTypes(
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    const run = () => this.materializeTypesCurrent(options);
    return this.context.supplied ? this.mutationQueue.run(run, options) : run();
  }

  private async materializeTypesCurrent(
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    return this.retention.run(state.snapshot, async () => {
      const materialized: {
        record: WebComponentRecord;
        stored: MaterializedReference[];
      }[] = [];
      for (const current of this.registry.enrichedRecords()) {
        const record = structuredClone(current);
        const stored = await state.memberTypes.materializeRecordTypes(record);
        assertNotCancelled(options);
        this.assertCurrent(state);
        materialized.push({record, stored});
      }

      this.assertCurrent(state);
      for (const {record, stored} of materialized) {
        this.registry.setEnriched(record);
        for (const {memberName, reference, access} of stored) {
          this.lazyQueries.track(
            reference,
            record.declarationEvidence,
            memberName,
            access
          );
        }
      }

      return this.assembleLazyResult(state);
    });
  }

  async update(
    overlays: readonly SourceOverlay[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    return this.changeOverlays(overlays, [], options);
  }

  async removeOverlays(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    assertNotCancelled(options);
    const names = fileNames.map((fileName) =>
      this.configuration.absolutePath(fileName)
    );

    return names.length > 0
      ? this.changeOverlays([], names, options)
      : this.collect(options);
  }

  private changeOverlays(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    return this.mutationQueue.run(() => {
      this.ensureNotDisposed();
      if (this.context.supplied)
        throw new Error('Cannot change overlays on a supplied program.');
      const removed = removedFileNames.filter((fileName) =>
        this.overlays.has(fileName)
      );
      if (removedFileNames.length > 0 && removed.length === 0) {
        return this.collect(options);
      }

      return this.lazy
        ? this.updateLazy(overlays, removed, options)
        : this.updateEager(overlays, removed, options);
    }, options);
  }

  private async updateEager(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    const previous = this.ensureActive();
    const {changedFiles, nextOverlays} = this.prepareOverlays(
      overlays,
      removedFileNames
    );
    this.baseDocumentationCache.invalidate(changedFiles);
    let next: SessionState | undefined;
    try {
      next = await this.buildSnapshot({
        previous: removedFileNames.length > 0 ? undefined : previous,
        changedFiles,
        options,
        overlays: nextOverlays,
      });
      const redirected = changedFiles.some(
        (file) => basename(file) === 'package.json'
      )
        ? manifestChanges(previous.graph, next.graph, changedFiles)
        : undefined;
      const cache = redirected
        ? new BaseDocumentationCache()
        : this.baseDocumentationCache;
      next.result = await createDiscoveryResult(
        this.generation + 1,
        next.graph,
        [...nextOverlays.keys()],
        next,
        previous.result &&
          previous.recovery.retainsProof(next.recovery) &&
          previous.recovery.artifacts.current(nextOverlays)
          ? {
              result: previous.result,
              refreshExports: !!redirected,
              affectedFiles:
                redirected ??
                getAffectedModuleFiles(previous.graph, changedFiles),
              moduleFiles: new Set(
                previous.graph.modules.map((module) => module.fileName)
              ),
            }
          : undefined,
        {baseDocumentationCache: cache}
      );
      assertNotCancelled(options);
      this.baseDocumentationCache = cache;
      this.replaceOverlays(nextOverlays);
      this.state = next;
      this.generation += 1;
      this.context.commit(next, next.result);
    } catch (error) {
      if (next) await next.snapshot.dispose();
      throw error;
    }
    await this.retention.retain(previous.snapshot);
    return next.result;
  }

  getTypeAtPosition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    return this.readSnapshot(options, (state) =>
      state.semantics.getTypeAtPosition(
        this.configuration.absolutePath(fileName),
        position
      )
    );
  }

  getTypeAtRange(
    fileName: string,
    range: SourceRange,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    return this.readSnapshot(options, (state) =>
      state.semantics.getTypeAtRange(
        this.configuration.absolutePath(fileName),
        range
      )
    );
  }

  isProjectSourceFile(fileName: string): boolean {
    const canonical = this.configuration.absolutePath(fileName);
    if (
      !this.state &&
      !this.validatedSourceFiles &&
      !this.configuration.includesRoot(canonical) &&
      !this.isDependencySource(canonical)
    ) {
      throw new Error(
        'Project source membership is not initialized; use validateProjectSourceFile.'
      );
    }
    return this.projectSourceError(canonical) === undefined;
  }

  async validateProjectSourceFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    this.ensureNotDisposed();
    assertNotCancelled(options);
    while (
      (!this.state && this.initialScopeQueue.pending) ||
      this.mutationQueue.pending
    ) {
      await Promise.all([
        this.initialScopeQueue.idle(),
        this.mutationQueue.idle(),
      ]);
      this.ensureNotDisposed();
      assertNotCancelled(options);
    }
    return this.validateProjectSourceFileCurrent(fileName, options);
  }

  private async validateProjectSourceFileCurrent(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    const canonicalFileName = this.configuration.absolutePath(fileName);
    if (this.isDependencySource(canonicalFileName)) {
      return false;
    }

    if (this.state) {
      return this.readSnapshot(options, (state) =>
        this.includesProjectSource(state, canonicalFileName)
      );
    }

    const lease = this.initialPrograms.acquire(() =>
      this.snapshots.createInitialProgram(new Map(this.overlays))
    );
    try {
      const initial = await lease.promise;
      const sourceFiles = await this.snapshots.sourceFiles(initial);
      const valid = await this.includesProjectSource(
        initial,
        canonicalFileName
      );
      assertNotCancelled(options);
      if (this.initialPrograms.isCurrent(lease)) {
        this.validatedSourceFiles = sourceFiles;
      }
      return valid;
    } finally {
      await this.initialPrograms.release(lease);
    }
  }

  async extractTaggedTemplates(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TaggedTemplateRecord[]> {
    assertNotCancelled(options);
    const canonicalFileName = this.configuration.absolutePath(fileName);
    const cold = this.lazy && !this.state;
    if (cold) {
      await this.collectScope([canonicalFileName], {
        ...options,
        projectSourcesOnly: true,
      });
    } else if (this.mutationQueue.pending) {
      await this.mutationQueue.idle();
    }

    return this.readSnapshot(options, async (state) => {
      if (!cold) {
        await this.assertProjectSource(state, canonicalFileName);
        assertNotCancelled(options);
      }

      const templates = (state.templates ??= new Map());
      let pending = templates.get(canonicalFileName);
      if (!pending) {
        pending = extractRecords({
          program: state.project.program,
          project: this.project,
          snapshotId: state.snapshotId,
          fileName: canonicalFileName,
          registerExpressionNode: (range, node) =>
            state.semantics.registerNodeAtRange(canonicalFileName, range, node),
        });
        templates.set(canonicalFileName, pending);
        pending.catch(() => templates.delete(canonicalFileName));
      }

      // Public extraction records are mutable. Keep the snapshot copy private.
      return structuredClone(await pending);
    });
  }

  getTypeText(
    reference: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<string> {
    return this.readSnapshot(options, ({semantics}) =>
      semantics.getTypeText(reference)
    );
  }

  isAssignable(
    source: SemanticReference,
    target: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    return this.readSnapshot(options, ({semantics}) =>
      semantics.isAssignable(source, target)
    );
  }

  private async readSnapshot<T>(
    options: DiscoveryOperationOptions | undefined,
    operation: (state: SessionState) => Promise<T>
  ): Promise<T> {
    assertNotCancelled(options);
    const state = this.ensureActive();
    const result = await this.retention.run(state.snapshot, () =>
      operation(state)
    );

    assertNotCancelled(options);
    return result;
  }

  async getTimingInfo(): Promise<DiscoveryTimingInfo> {
    this.ensureNotDisposed();
    return this.api.getTimingInfo();
  }

  async resetTimingInfo(): Promise<void> {
    this.ensureNotDisposed();
    return this.api.resetTimingInfo();
  }

  dispose(): Promise<void> {
    this.disposed = true;
    this.disposePromise ??= this.disposeWorker();
    return this.disposePromise;
  }

  private async updateLazy(
    overlays: readonly SourceOverlay[],
    removed: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    if (this.state === undefined) {
      const {changedFiles, nextOverlays} = this.prepareOverlays(
        overlays,
        removed
      );
      if (changedFiles.length > 0) {
        await this.initialPrograms.invalidate();
        assertNotCancelled(options);
        this.validatedSourceFiles = undefined;
      }

      if (this.state === undefined) {
        this.replaceOverlays(nextOverlays);
        this.baseDocumentationCache.invalidate(changedFiles);
        this.generation += 1;
        const result = this.emptyResult();
        this.context.commit(undefined, result);
        return result;
      }
    }

    const previous = this.ensureActive();
    const {changedFiles, nextOverlays} = this.prepareOverlays(
      overlays,
      removed
    );
    this.baseDocumentationCache.invalidate(changedFiles);
    let next: SessionState | undefined;
    try {
      next = await this.buildSnapshot({
        previous: removed.length > 0 ? undefined : previous,
        changedFiles,
        options,
        overlays: nextOverlays,
      });
      next.index = new RegistrationIndex();
      await this.refreshIndex(
        next,
        removed.length ? undefined : previous,
        changedFiles
      );
      const graph = previous.indexGraph ?? previous.graph;
      const redirected = changedFiles.some(
        (file) => basename(file) === 'package.json'
      );
      const affectedFiles = new Set(
        redirected
          ? manifestChanges(graph, next.indexGraph ?? next.graph, changedFiles)
          : getAffectedModuleFiles(graph, changedFiles)
      );
      if (redirected) {
        const copies = [...this.registry.enrichedRecords()].map((record) => {
          const copy = {...record};
          delete copy.consumerProvenance;
          return copy;
        });
        await collectConsumerProvenance(
          copies,
          next.graph.modules,
          next.collector
        );
        for (const copy of copies) {
          const prior = this.registry.getEnriched(copy.declarationEvidence.id);
          if (
            !isDeepStrictEqual(
              prior?.consumerProvenance,
              copy.consumerProvenance
            )
          )
            affectedFiles.add(copy.declarationEvidence.fileName);
        }
        for (const entry of next.index.values()) {
          if (
            !isDeepStrictEqual(previous.index?.get(entry.declaration.id), entry)
          )
            affectedFiles.add(entry.declaration.fileName);
        }
        this.baseDocumentationCache.invalidate(affectedFiles);
      }
      assertNotCancelled(options);
      // Template source membership excludes explicit package roots.
      this.registry.retainScope(new Set(next.graph.rootFiles));
      if (
        !previous.recovery.retainsProof(next.recovery) ||
        !previous.recovery.artifacts.current(nextOverlays)
      ) {
        for (const owner of previous.recovery.owners.values())
          affectedFiles.add(owner.fragment.declaration.fileName);
      }
      this.registry.invalidateAffected(affectedFiles);
      this.registry.retainIndexed(next.index.ids());
      this.lazyQueries.registerSuccessors(next, this.registry.enrichedIds());
      this.replaceOverlays(nextOverlays);
      this.state = next;
    } catch (error) {
      if (next) await next.snapshot.dispose();
      throw error;
    }
    const result = this.assembleLazyResult(next);
    await this.retention.retain(previous.snapshot);
    return result;
  }

  private prepareOverlays(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[] = []
  ): {changedFiles: string[]; nextOverlays: Map<string, string>} {
    const nextOverlays = new Map(this.overlays);
    const changedFiles: string[] = [];
    for (const overlay of overlays) {
      const fileName = this.configuration.absolutePath(overlay.fileName);
      nextOverlays.set(fileName, overlay.text);
      changedFiles.push(fileName);
    }
    for (const fileName of removedFileNames) {
      if (nextOverlays.delete(fileName)) {
        changedFiles.push(fileName);
      }
    }
    return {changedFiles, nextOverlays};
  }

  private replaceOverlays(overlays: ReadonlyMap<string, string>): void {
    this.overlays.clear();
    for (const [fileName, text] of overlays) {
      this.overlays.set(fileName, text);
    }
  }

  private assembleLazyResult(state: SessionState): DiscoveryResult {
    const result = this.deriveLazyResult(state, this.registry);
    this.generation = result.generation;
    state.result = result;
    this.context.commit(state, result);
    return result;
  }

  private deriveLazyResult(
    state: SessionState,
    registry: ComponentRegistry,
    observations: DiscoveryResult | undefined = state.result
  ): DiscoveryResult {
    const moduleResolutionFallbackCount =
      state.observedFallbacks ??
      (state.graph.moduleResolutionFallbackCount === undefined
        ? undefined
        : state.graph.moduleResolutionFallbackCount +
          (state.indexGraph?.moduleResolutionFallbackCount ?? 0));
    const result = registry.assemble({
      index: state.index!,
      graph: state.indexGraph ?? state.graph,
      snapshotId: state.snapshotId,
      generation: this.generation + 1,
      overlayFiles: [...this.overlays.keys()],
      ...(moduleResolutionFallbackCount !== undefined
        ? {moduleResolutionFallbackCount}
        : {}),
      issues: state.graph.unresolvedModules.map(unresolvedModuleIssue),
    });
    if (this.context.supplied) {
      // Only the scoped graph contributes unresolved imports. Enrichment keeps that graph.
      result.observedImporters =
        observations?.observedImporters ??
        Object.freeze(state.graph.modules.map((module) => module.fileName));
      result.resolutionFiles = resolutionFiles(state);
      result.lookupDirectories = resolutionFiles(state, 'directories');
    }

    if (state.recovery.artifacts.observations.size) {
      result.metadataFiles =
        observations?.metadataFiles ?? state.recovery.artifacts.files();
    }

    return result;
  }

  private emptyResult(): DiscoveryResult {
    const overlayFiles = [...this.overlays.keys()].sort();
    return {
      project: this.project,
      snapshotId: '',
      generation: this.generation,
      components: [],
      issues: [],
      containsOverlays: overlayFiles.length > 0,
      overlayFiles,
      ...(this.collectTiming ? {moduleResolutionFallbackCount: 0} : {}),
    };
  }

  private async refreshIndex(
    state: SessionState,
    previous?: SessionState,
    changedFiles: readonly string[] = []
  ): Promise<void> {
    if (
      previous?.index &&
      (previous.recovery === state.recovery ||
        !previous.recovery.artifacts.observations.size) &&
      (await state.index!.refreshRenames(
        previous.index,
        {
          program: previous.project.program,
          graph: previous.indexGraph ?? previous.graph,
        },
        {
          program: state.project.program,
          graph: state.indexGraph ?? state.graph,
        },
        changedFiles
      ))
    )
      return;
    const context = await createMetadataContext(
      state.project.program,
      this.configuration.roots,
      state.indexGraph ?? state.graph,
      {recovery: state.recovery}
    );
    await state.index!.refresh(context);
    state.recovery.validate();
  }

  private buildSnapshot({
    previous,
    changedFiles = [],
    scope,
    options,
    validateSourceFiles,
    initial,
    overlays = this.overlays,
  }: {
    previous?: SessionState | undefined;
    changedFiles?: readonly string[];
    scope?: readonly string[];
    options?: DiscoveryOperationOptions | undefined;
    validateSourceFiles?: readonly string[];
    initial?: ProjectSnapshot | undefined;
    overlays?: ReadonlyMap<string, string>;
  } = {}): Promise<SessionState> {
    const graphRoots = this.lazy
      ? [...(scope ?? this.registry.activeScope)]
      : this.configuration.roots;
    let reconcileScope = false;
    if (this.lazy && changedFiles.length > 0) {
      const configured = new Set(this.configuration.roots);
      reconcileScope = graphRoots.some((fileName) => !configured.has(fileName));
    }

    return this.snapshots.build({
      graphRoots,
      reconcileScope,
      ...(initial ? {initial} : {}),
      ...(validateSourceFiles ? {validateSourceFiles} : {}),
      overlays,
      ...(options ? {operation: options} : {}),
      ...(this.lazy
        ? {
            indexGraphRoots: this.configuration.roots,
            retainProgramRoots: this.configuration.roots,
          }
        : {}),
      ...(previous ? {previous: {snapshot: previous, changedFiles}} : {}),
    });
  }

  private async disposeWorker(): Promise<void> {
    await Promise.all([
      this.initialScopeQueue.idle(),
      this.mutationQueue.idle(),
    ]);
    await this.initialPrograms.disposeAll();
    this.validatedSourceFiles = undefined;
    this.state = undefined;
    this.context.detached();
    if (this.ownsContext) await this.context.dispose();
  }

  private async assertProjectSource(
    state: SessionState,
    fileName: string
  ): Promise<void> {
    if (this.isDependencySource(fileName)) {
      throw new Error('Dependency sources are not template-analysis inputs.');
    }

    if (!(await this.includesProjectSource(state, fileName))) {
      throw new Error('Template analysis requires a project source file.');
    }
  }

  private projectSourceError(fileName: string): Error | undefined {
    const canonical = this.configuration.absolutePath(fileName);
    if (this.isDependencySource(canonical)) {
      return new Error('Dependency sources are not template-analysis inputs.');
    }

    const included = this.state
      ? this.state.sourceFiles.has(canonical)
      : (this.validatedSourceFiles?.has(canonical) ??
        this.configuration.includesRoot(canonical));
    return included
      ? undefined
      : new Error('Template analysis requires a project source file.');
  }

  private isDependencySource(fileName: string): boolean {
    return fileName.replaceAll('\\', '/').includes('/node_modules/');
  }

  private async includesProjectSource(
    state: Pick<SessionState, 'project'>,
    fileName: string
  ): Promise<boolean> {
    const sourceFile = await readProgramSource(state.project.program, fileName);
    if (!sourceFile || this.isDependencySource(sourceFile.fileName)) {
      return false;
    }
    return !(
      (await state.project.program.isSourceFileFromExternalLibrary(
        sourceFile
      )) || (await state.project.program.isSourceFileDefaultLibrary(sourceFile))
    );
  }

  private ensureNotDisposed(): void {
    if (this.disposed) {
      throw new Error('Discovery session is disposed.');
    }
  }

  /** Prevent a late lazy operation from publishing into a successor registry. */
  private assertCurrent(state: SessionState): void {
    this.ensureNotDisposed();
    if (state !== this.state) {
      throw new Error('The discovery snapshot is stale.');
    }
  }

  private ensureActive(): SessionState {
    this.ensureNotDisposed();
    if (this.state === undefined) {
      throw new Error(
        this.lazy
          ? 'Discovery session has no active scope.'
          : 'Discovery session is disposed.'
      );
    }
    return this.state;
  }

  private ensureLazy(): void {
    this.ensureNotDisposed();
    if (!this.lazy) {
      throw new Error('Discovery session is not in lazy mode.');
    }
  }
}
