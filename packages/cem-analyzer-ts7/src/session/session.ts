import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';

import {API} from 'typescript/async';

import {ComponentRegistry} from '../registry/component-registry.js';
import type {
  DiscoveryOperationOptions,
  DiscoveryOptions,
  DiscoveryResult,
  DiscoveryScopeOptions,
  DiscoveryTimingInfo,
  FrameworkName,
  MemberTypeQuery,
  ProjectIdentity,
  SemanticReference,
  SourceOverlay,
  SourceRange,
  TaggedTemplateRecord,
  TemplateBindingSemantics,
  WebComponentRecord,
} from '../contracts.js';
import {
  applySuperclassProvenance,
  collectConsumerProvenance,
  createDiscoveryResult,
  getPackageIdentity,
} from '../discovery/discovery.js';
import {BaseDocumentationCache} from '../discovery/base-documentation-cache.js';
import {InitialProgramCache} from './initial-program.js';
import {LazyQueryTracker} from './lazy-queries.js';
import {OperationQueue} from './operation-queue.js';
import {
  createMetadataContext,
  mergeComponentMetadata,
} from '../discovery/metadata.js';
import {
  getAffectedModuleFiles,
  type ProjectSnapshot,
} from '../graph/module-graph.js';
import {RegistrationIndex} from '../registry/registration-index.js';
import {SessionConfiguration} from './configuration.js';
import {SnapshotFactory, type DiscoverySnapshot} from './snapshot-factory.js';
import {SnapshotRetention} from './snapshot-retention.js';
import {assertNotCancelled} from './operations.js';
import {extractTaggedTemplates as extractRecords} from '../templates/index.js';
import {
  builtInFrameworkStrategies,
  collectFrameworkMetadata,
  type ComponentFrameworkFragment,
} from '../strategies/index.js';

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
  getTemplateBindingSemantics(
    framework: FrameworkName
  ): TemplateBindingSemantics;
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

interface SessionState extends DiscoverySnapshot {
  index?: RegistrationIndex | undefined;
  fullFragments?: ComponentFrameworkFragment[] | undefined;
  result?: DiscoveryResult;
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
  if (
    options.retentionBound !== undefined &&
    (!Number.isInteger(options.retentionBound) || options.retentionBound < 0)
  ) {
    throw new Error('retentionBound must be a non-negative integer.');
  }
  const currentDirectory = resolve(options.currentDirectory ?? process.cwd());
  const api = new API({
    cwd: currentDirectory,
    runExternalCode: false,
    collectTiming: options.collectTiming ?? false,
  });
  const session = new DiscoverySessionImpl(api, options, currentDirectory);
  try {
    await session.initialize();
    return session;
  } catch (error) {
    await session.dispose();
    throw error;
  }
}

/**
 * The single session facade and lifecycle owner. Configuration reading,
 * snapshot construction, retention, and lazy query tracking live in dedicated
 * collaborators; eager mode keeps the verified one-shot pipeline, while lazy
 * mode defers construction to the first scoped request.
 */
class DiscoverySessionImpl implements LazyDiscoverySession {
  private readonly api: API;
  private readonly project: ProjectIdentity;
  private readonly lazy: boolean;
  private readonly collectTiming: boolean;
  private readonly configuration: SessionConfiguration;
  private readonly snapshots: SnapshotFactory;
  private readonly registry: ComponentRegistry;
  private readonly retention: SnapshotRetention;
  private readonly lazyQueries = new LazyQueryTracker();
  private readonly baseDocumentationCache = new BaseDocumentationCache();
  private readonly overlays = new Map<string, string>();
  private readonly initialPrograms = new InitialProgramCache();
  private readonly initialScopeQueue = new OperationQueue();
  private readonly mutationQueue = new OperationQueue();
  // Membership belongs to the committed overlay, even if its native program
  // was retired while preparing a change that was subsequently cancelled.
  private validatedSourceFiles: ReadonlySet<string> | undefined;
  private state: SessionState | undefined;
  private generation = 1;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;

  constructor(api: API, options: DiscoveryOptions, currentDirectory: string) {
    this.api = api;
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
      api,
      this.configuration,
      this.project,
      this.collectTiming
    );
    this.registry = new ComponentRegistry(this.project);
    this.retention = new SnapshotRetention(options.retentionBound);
    for (const overlay of options.overlays ?? []) {
      this.overlays.set(
        this.configuration.absolutePath(overlay.fileName),
        overlay.text
      );
    }
  }

  async initialize(): Promise<void> {
    await this.configuration.read(this.api);
    if (!this.lazy) {
      this.state = await this.buildSnapshot();
    }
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
    const result = await createDiscoveryResult(
      this.project,
      state.snapshotId,
      this.generation,
      state.graph,
      [...this.overlays.keys()],
      state.semantics,
      state.project,
      undefined,
      {baseDocumentationCache: this.baseDocumentationCache}
    );
    assertNotCancelled(options);
    state.result = result;
    return result;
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
      return this.assembleLazyResult(this.state);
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
        state = await this.buildSnapshot(
          undefined,
          [],
          [...scope],
          options,
          projectFiles,
          reuseInitial ? initial : undefined
        );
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
    let hasNewModules = false;
    try {
      next = await this.buildSnapshot(previous, [], [...scope], options);
      const previousFiles = new Set(
        (previous.indexGraph ?? previous.graph).modules.map(
          (module) => module.fileName
        )
      );
      hasNewModules = (next.indexGraph ?? next.graph).modules.some(
        (module) => !previousFiles.has(module.fileName)
      );
      if (hasNewModules) {
        next.index = new RegistrationIndex();
        await this.refreshIndex(next);
      } else {
        next.index = previous.index;
      }
      assertNotCancelled(options);
    } catch (error) {
      if (next) await next.snapshot.dispose();
      throw error;
    }
    this.registry.extendScope([...scope]);
    if (hasNewModules) {
      this.registry.retainIndexed(next.index!.ids());
    }
    this.state = next;
    await this.retention.retain(previous.snapshot);
    return this.assembleLazyResult(next);
  }

  async enrich(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    const context = await createMetadataContext(
      state.project.program,
      this.configuration.roots,
      state.indexGraph ?? state.graph,
      {
        snapshotId: state.snapshotId,
        baseDocumentationCache: this.baseDocumentationCache,
      }
    );
    assertNotCancelled(options);
    const fullFragments =
      state.fullFragments ?? (await collectFrameworkMetadata(context));
    const records: WebComponentRecord[] = [];
    for (const id of componentIds) {
      assertNotCancelled(options);
      if (this.registry.getEnriched(id)) {
        continue;
      }
      const entry = state.index?.get(id);
      if (!entry) {
        throw new Error(`Component is not indexed: ${id}`);
      }
      const record = await state.semantics.collectClassSemantics(
        entry.declaration,
        false
      );
      if (!record) {
        throw new Error(`Cannot collect semantics for component: ${id}`);
      }
      const module = (state.indexGraph ?? state.graph).modules.find(
        (candidate) =>
          candidate.fileName === record.declarationEvidence.fileName
      );
      const packageIdentity = module ? getPackageIdentity(module) : undefined;
      if (packageIdentity) {
        record.declarationEvidence.package = packageIdentity;
      }
      const [merged] = await mergeComponentMetadata(
        [record],
        context,
        fullFragments
      );
      if (merged) {
        applySuperclassProvenance(
          merged,
          (state.indexGraph ?? state.graph).modules
        );
        await collectConsumerProvenance(
          merged,
          state.graph.modules,
          state.semantics
        );
        records.push(merged);
      }
    }
    assertNotCancelled(options);
    state.fullFragments = fullFragments;
    for (const record of records) {
      this.registry.setEnriched(record);
    }
    return this.assembleLazyResult(state);
  }

  async getMemberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    const record = this.registry.getEnriched(componentId);
    if (!record) {
      return undefined;
    }
    const query = await state.semantics.getMemberTypeQuery(
      record.declarationEvidence,
      memberName
    );
    assertNotCancelled(options);
    if (query) {
      this.lazyQueries.track(
        query.reference,
        record.declarationEvidence,
        memberName
      );
    }
    return query;
  }

  async getMemberWriteType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    const record = this.registry.getEnriched(componentId);
    if (!record) {
      return undefined;
    }

    const query = await state.semantics.getMemberWriteTypeQuery(
      record.declarationEvidence,
      memberName
    );
    assertNotCancelled(options);
    if (query) {
      this.lazyQueries.track(
        query.reference,
        record.declarationEvidence,
        memberName,
        'write'
      );
    }
    return query;
  }

  async materializeTypes(
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    this.ensureLazy();
    assertNotCancelled(options);
    const state = this.ensureActive();
    const materialized: {
      record: WebComponentRecord;
      stored: {memberName: string; reference: SemanticReference}[];
    }[] = [];
    for (const current of this.registry.enrichedRecords()) {
      const record = structuredClone(current);
      const stored = await state.semantics.materializeRecordTypes(record);
      assertNotCancelled(options);
      materialized.push({record, stored});
    }
    for (const {record, stored} of materialized) {
      this.registry.setEnriched(record);
      for (const {memberName, reference} of stored) {
        this.lazyQueries.track(
          reference,
          record.declarationEvidence,
          memberName
        );
      }
    }
    return this.assembleLazyResult(state);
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
    if (this.lazy && names.length > 0) {
      return this.updateLazy([], names, options);
    }

    const removed = names.filter((fileName) => this.overlays.has(fileName));
    if (removed.length === 0) {
      return this.collect(options);
    }
    return this.changeOverlays([], removed, options);
  }

  private async changeOverlays(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    assertNotCancelled(options);
    if (this.lazy) {
      return this.updateLazy(overlays, removedFileNames, options);
    }
    const previous = this.ensureActive();
    const {changedFiles, originalOverlays} = this.applyOverlays(
      overlays,
      removedFileNames
    );
    this.baseDocumentationCache.invalidate(changedFiles);
    let next: SessionState | undefined;
    try {
      next = await this.buildSnapshot(
        removedFileNames.length > 0 ? undefined : previous,
        changedFiles,
        undefined,
        options
      );
      next.result = await createDiscoveryResult(
        this.project,
        next.snapshotId,
        this.generation + 1,
        next.graph,
        [...this.overlays.keys()],
        next.semantics,
        next.project,
        previous.result
          ? {
              result: previous.result,
              affectedFiles: getAffectedModuleFiles(
                previous.graph,
                changedFiles
              ),
              moduleFiles: new Set(
                previous.graph.modules.map((module) => module.fileName)
              ),
            }
          : undefined,
        {baseDocumentationCache: this.baseDocumentationCache}
      );
      assertNotCancelled(options);
      this.state = next;
      this.generation += 1;
    } catch (error) {
      if (next) await next.snapshot.dispose();
      this.restoreOverlays(originalOverlays);
      throw error;
    }
    await this.retention.retain(previous.snapshot);
    return next.result;
  }

  async getTypeAtPosition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    assertNotCancelled(options);
    const state = this.ensureActive();
    const canonicalFileName = this.configuration.absolutePath(fileName);
    if (
      (await state.project.program.getSourceFile(canonicalFileName)) ===
      undefined
    ) {
      return undefined;
    }
    const result = await state.semantics.getTypeAtPosition(
      canonicalFileName,
      position
    );
    assertNotCancelled(options);
    return result;
  }

  async getTypeAtRange(
    fileName: string,
    range: SourceRange,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    assertNotCancelled(options);
    const state = this.ensureActive();
    const canonicalFileName = this.configuration.absolutePath(fileName);
    const result = await state.semantics.getTypeAtRange(
      canonicalFileName,
      range
    );
    assertNotCancelled(options);
    return result;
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
      const valid = await this.includesProjectSource(
        this.state,
        canonicalFileName
      );
      assertNotCancelled(options);
      return valid;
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
    if (this.lazy && !this.state) {
      await this.collectScope([canonicalFileName], {
        ...options,
        projectSourcesOnly: true,
      });
    } else {
      if (this.mutationQueue.pending) {
        await this.mutationQueue.idle();
        assertNotCancelled(options);
      }
      await this.assertProjectSource(canonicalFileName);
    }
    const state = this.ensureActive();
    const result = await extractRecords({
      program: state.project.program,
      project: this.project,
      snapshotId: state.snapshotId,
      fileName: canonicalFileName,
      registerExpressionNode: (range, node) =>
        state.semantics.registerNodeAtRange(canonicalFileName, range, node),
    });
    assertNotCancelled(options);
    return result;
  }

  getTemplateBindingSemantics(
    framework: FrameworkName
  ): TemplateBindingSemantics {
    const templateSemantics = builtInFrameworkStrategies.find(
      (strategy) => strategy.name === framework
    )?.templateSemantics;
    if (!templateSemantics) {
      throw new Error(
        `Template binding semantics are unavailable for framework '${framework}'.`
      );
    }
    return {
      classifyBindingValue: async (reference, options) => {
        assertNotCancelled(options);
        const state = this.ensureActive();
        const type = await state.semantics.resolveType(reference);
        const result = await templateSemantics.classifyBindingValue(
          state.project.checker,
          type
        );
        assertNotCancelled(options);
        return result;
      },
      mayBeStaticValue: async (reference, options) => {
        assertNotCancelled(options);
        const state = this.ensureActive();
        const type = await state.semantics.resolveType(reference);
        const result = await templateSemantics.mayBeStaticValue(
          state.project.checker,
          type
        );
        assertNotCancelled(options);
        return result;
      },
      checkBooleanBinding: async (source, target, options) => {
        assertNotCancelled(options);
        const state = this.ensureActive();
        const [sourceType, targetType] = await Promise.all([
          state.semantics.resolveType(source),
          state.semantics.resolveType(target),
        ]);
        const result = await templateSemantics.checkBooleanBinding(
          state.project.checker,
          sourceType,
          targetType
        );
        assertNotCancelled(options);
        return result;
      },
      checkEventListener: async (reference, options) => {
        assertNotCancelled(options);
        const state = this.ensureActive();
        const type = await state.semantics.resolveType(reference);
        const result = await templateSemantics.checkEventListener(
          state.project.checker,
          type
        );
        assertNotCancelled(options);
        return result;
      },
    };
  }

  async getTypeText(
    reference: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<string> {
    assertNotCancelled(options);
    const state = this.ensureActive();
    const result = await state.semantics.getTypeText(reference);
    assertNotCancelled(options);
    return result;
  }

  async isAssignable(
    source: SemanticReference,
    target: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    assertNotCancelled(options);
    const state = this.ensureActive();
    const result = await state.semantics.isAssignable(source, target);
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
    removedFileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    return this.mutationQueue.run(
      () => this.updateLazyCurrent(overlays, removedFileNames, options),
      options
    );
  }

  private async updateLazyCurrent(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<DiscoveryResult> {
    this.ensureNotDisposed();
    assertNotCancelled(options);
    const removed = removedFileNames.filter((fileName) =>
      this.overlays.has(fileName)
    );
    if (removedFileNames.length > 0 && removed.length === 0) {
      return this.collect(options);
    }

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
        return this.emptyResult();
      }
    }

    const previous = this.ensureActive();
    const {changedFiles, originalOverlays} = this.applyOverlays(
      overlays,
      removed
    );
    this.baseDocumentationCache.invalidate(changedFiles);
    let next: SessionState | undefined;
    try {
      next = await this.buildSnapshot(
        removed.length > 0 ? undefined : previous,
        changedFiles,
        undefined,
        options
      );
      next.index = new RegistrationIndex();
      await this.refreshIndex(next);
      const affectedFiles = getAffectedModuleFiles(
        previous.indexGraph ?? previous.graph,
        changedFiles
      );
      assertNotCancelled(options);
      // Template source membership excludes explicit package roots.
      this.registry.retainScope(new Set(next.graph.rootFiles));
      this.registry.invalidateAffected(affectedFiles);
      this.registry.retainIndexed(next.index.ids());
      this.lazyQueries.registerSuccessors(
        next.semantics,
        this.registry.enrichedIds()
      );
      this.state = next;
    } catch (error) {
      if (next) await next.snapshot.dispose();
      this.restoreOverlays(originalOverlays);
      throw error;
    }
    await this.retention.retain(previous.snapshot);
    return this.assembleLazyResult(next);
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

  private applyOverlays(
    overlays: readonly SourceOverlay[],
    removedFileNames: readonly string[] = []
  ): {
    changedFiles: string[];
    originalOverlays: Map<string, string>;
  } {
    const {changedFiles, nextOverlays} = this.prepareOverlays(
      overlays,
      removedFileNames
    );
    const originalOverlays = new Map(this.overlays);
    this.replaceOverlays(nextOverlays);
    return {changedFiles, originalOverlays};
  }

  private replaceOverlays(overlays: ReadonlyMap<string, string>): void {
    this.overlays.clear();
    for (const [fileName, text] of overlays) {
      this.overlays.set(fileName, text);
    }
  }

  private restoreOverlays(originalOverlays: ReadonlyMap<string, string>): void {
    this.replaceOverlays(originalOverlays);
  }

  private assembleLazyResult(state: SessionState): DiscoveryResult {
    this.generation += 1;
    const moduleResolutionFallbackCount =
      state.graph.moduleResolutionFallbackCount === undefined
        ? undefined
        : state.graph.moduleResolutionFallbackCount +
          (state.indexGraph?.moduleResolutionFallbackCount ?? 0);
    const result = this.registry.assemble({
      index: state.index!,
      graph: state.indexGraph ?? state.graph,
      snapshotId: state.snapshotId,
      generation: this.generation,
      overlayFiles: [...this.overlays.keys()],
      ...(moduleResolutionFallbackCount !== undefined
        ? {moduleResolutionFallbackCount}
        : {}),
      issues: state.graph.unresolvedModules.map((module) => ({
        code: 'unresolved-module',
        message: `Cannot resolve '${module.moduleSpecifier}' from '${module.fileName}'.`,
        fileName: module.fileName,
      })),
    });
    state.result = result;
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

  private async refreshIndex(state: SessionState): Promise<void> {
    const context = await createMetadataContext(
      state.project.program,
      this.configuration.roots,
      state.indexGraph ?? state.graph
    );
    await state.index!.refresh(context);
  }

  private buildSnapshot(
    previous?: SessionState,
    changedFiles: readonly string[] = [],
    scope?: readonly string[],
    options?: DiscoveryOperationOptions,
    validateSourceFiles?: readonly string[],
    initial?: ProjectSnapshot
  ): Promise<SessionState> {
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
      overlays: this.overlays,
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
    if (this.state !== undefined) {
      await this.retention.retain(this.state.snapshot);
      this.state = undefined;
    }
    await this.retention.disposeAll();
    await this.api.close();
  }

  private async assertProjectSource(fileName: string): Promise<void> {
    if (this.isDependencySource(fileName)) {
      throw new Error('Dependency sources are not template-analysis inputs.');
    }

    const state = this.ensureActive();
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
    const sourceFile = await state.project.program.getSourceFile(fileName);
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
