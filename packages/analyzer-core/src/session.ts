import {releaseResults} from './template/current-results.js';
import {projectContext} from './project-context.js';
import {resolve} from 'node:path';
import {API} from 'typescript/async';
import {
  ProjectContext,
  createEmbeddedDiscovery,
} from '@ts7-lit-analyzer/cem-analyzer-ts7/embedded';
import {
  type DiscoveryOperationOptions,
  type DiscoveryOptions,
  type DiscoveryResult,
  type DiscoveryScopeOptions,
  type DiscoverySession,
  type DiscoveryTimingInfo,
  type LazyDiscoverySession,
  type MemberTypeQuery,
  type SemanticReference,
  type SourceOverlay,
  type SourceRange,
  type TaggedTemplateRecord,
} from '@ts7-lit-analyzer/cem-analyzer-ts7';

import {successorView, findProperty, type RegistryView} from './registry.js';
import {RegistrySemantics, type SemanticProvider} from './semantics.js';
import type {WebComponentRecord} from '@ts7-lit-analyzer/cem-analyzer-ts7';

/**
 * A single-project registry session owns the TS7 context shared with embedded
 * discovery. Its immutable views expose only public records and references.
 */
export interface RegistrySession {
  readonly eagerness: 'eager' | 'lazy';

  /**
   * Collects an eager registry view. A lazy session returns its current view
   * without expanding the active scope.
   */
  collect(options?: DiscoveryOperationOptions): Promise<RegistryView>;

  /** Applies unsaved source overlays and returns a successor registry view. */
  update(
    overlays: readonly SourceOverlay[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView>;

  /**
   * Removes unsaved overlays and restores configured or filesystem content.
   * Names without an active overlay are ignored.
   */
  removeOverlays(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView>;

  /**
   * Returns a member's display type and semantic reference, or `undefined`
   * when no collected type is available.
   */
  memberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined>;

  /** Returns a member's setter-aware write type for property assignment. */
  memberWriteType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined>;

  /** Returns the expression type reference at a source position. */
  getTypeAtPosition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined>;

  /** Returns the expression type reference for an exact AST range. */
  getTypeAtRange(
    fileName: string,
    range: SourceRange,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined>;

  /**
   * Returns whether a file belongs to the current program's source set. Before
   * lazy initialization, non-root membership is unknown and throws; use
   * validateProjectSourceFile for an authoritative cold answer.
   */
  isProjectSourceFile(fileName: string): boolean;

  /** Validates program membership before a lazy scope is expanded. */
  validateProjectSourceFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean>;

  /** Extracts serializable tagged templates from a project source file. */
  extractTaggedTemplates(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TaggedTemplateRecord[]>;

  /** Materializes checker-provided display text for a semantic reference. */
  getTypeText(
    reference: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<string>;

  /**
   * Checks assignability through the TypeScript checker. Both references must
   * belong to the current project and snapshot.
   */
  isAssignable(
    source: SemanticReference,
    target: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<boolean>;

  /**
   * Checks a source type against a member's collected semantic reference.
   * Display type text is never used for assignability.
   *
   * @throws {Error} If the member has no collected semantic type.
   */
  isAssignableToMember(
    source: SemanticReference,
    record: WebComponentRecord,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean>;

  /** Returns the engine's serializable diagnostic timing measurements. */
  getTimingInfo(): Promise<DiscoveryTimingInfo>;

  /** Clears client and native timing history for subsequent measurements. */
  resetTimingInfo(): Promise<void>;

  /** Returns the latest successfully applied view, if one exists. */
  current(): RegistryView | undefined;

  /** Disposes the engine and all snapshots retained by the session. */
  dispose(): Promise<void>;
}

export interface LazyRegistrySession extends RegistrySession {
  /**
   * Extends the active scope and returns a view whose records may still require
   * enrichment for complete semantics.
   */
  collectScope(
    files: readonly string[],
    options?: DiscoveryScopeOptions
  ): Promise<RegistryView>;

  /**
   * Collects complete component semantics and metadata for indexed IDs.
   *
   * @throws {Error} If an ID is not present in the current registration index.
   */
  enrich(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView>;

  /** Materializes display types for enriched members without expanding scope. */
  materializeTypes(options?: DiscoveryOperationOptions): Promise<RegistryView>;
}

export async function createRegistrySession(
  options: DiscoveryOptions & {eagerness: 'lazy'}
): Promise<LazyRegistrySession>;
export async function createRegistrySession(
  options: DiscoveryOptions
): Promise<RegistrySession>;
export async function createRegistrySession(
  options: DiscoveryOptions
): Promise<RegistrySession> {
  const client = new API({
    cwd: resolve(options.currentDirectory ?? process.cwd()),
    runExternalCode: false,
    collectTiming: options.collectTiming ?? false,
  });
  let context: ProjectContext | undefined;
  try {
    context = new ProjectContext(client, options.retentionBound);
    return await openRegistry(options, context);
  } catch (error) {
    if (context) await context.dispose();
    else await client.close();
    throw error;
  }
}

// Both client owners must attach discovery to their own context before exposing a view.
/** @internal */
export async function openRegistry(
  options: DiscoveryOptions,
  context: ProjectContext,
  beforeDispose?: () => Promise<void>
): Promise<RegistrySession> {
  const engine = await createEmbeddedDiscovery(options, context);
  return new RegistrySessionImpl(
    engine,
    options.eagerness === 'lazy',
    context,
    beforeDispose
  );
}

class RegistrySessionImpl implements LazyRegistrySession {
  readonly eagerness: 'eager' | 'lazy';
  private readonly engine: DiscoverySession;
  private readonly lazy: boolean;
  private readonly semantics: RegistrySemantics;
  readonly [projectContext]: ProjectContext;
  private latest: RegistryView | undefined;

  // Commit context and evidence together. Derive the index on first access,
  // even when an update is still waiting for its predecessor to retire.
  private get view(): RegistryView | undefined {
    const result = this[projectContext].committedResult;
    if (
      result &&
      (!this.latest || result.generation > this.latest.generation)
    ) {
      this.latest = successorView(result, this.latest);
    }

    return this.latest;
  }

  private disposed = false;
  private closing: Promise<void> | undefined;
  private readonly beforeDispose: (() => Promise<void>) | undefined;

  constructor(
    engine: DiscoverySession,
    lazy: boolean,
    context: ProjectContext,
    beforeDispose?: () => Promise<void>
  ) {
    this[projectContext] = context;
    this.beforeDispose = beforeDispose;
    this.engine = engine;
    this.lazy = lazy;
    this.eagerness = lazy ? 'lazy' : 'eager';
    const provider: SemanticProvider = {
      getMemberType: (componentId, memberName, options) =>
        this.resolveMemberType(componentId, memberName, options),
      isAssignable: (source, target, options) =>
        this.engine.isAssignable(source, target, options),
    };
    this.semantics = new RegistrySemantics(provider);
  }

  async collect(options?: DiscoveryOperationOptions): Promise<RegistryView> {
    this.ensureActive();
    return this.apply(await this.engine.collect(options), options);
  }

  async update(
    overlays: readonly SourceOverlay[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView> {
    this.ensureActive();
    // The engine checks cancellation at commit. A later abort cannot undo
    // the committed mutation while the previous snapshot is being released.
    return this.apply(await this.engine.update(overlays, options));
  }

  async removeOverlays(
    fileNames: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView> {
    this.ensureActive();
    return this.apply(await this.engine.removeOverlays(fileNames, options));
  }

  async collectScope(
    files: readonly string[],
    options?: DiscoveryScopeOptions
  ): Promise<RegistryView> {
    this.ensureActive();
    return this.apply(await this.lazyEngine().collectScope(files, options));
  }

  async enrich(
    componentIds: readonly string[],
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView> {
    this.ensureActive();
    return this.apply(
      await this.lazyEngine().enrich(componentIds, options),
      options
    );
  }

  async materializeTypes(
    options?: DiscoveryOperationOptions
  ): Promise<RegistryView> {
    this.ensureActive();
    return this.apply(
      await this.lazyEngine().materializeTypes(options),
      options
    );
  }

  async memberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    this.ensureActive();
    options?.signal?.throwIfAborted();
    return this.semantics.memberType(componentId, memberName, options);
  }

  async memberWriteType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    this.ensureActive();
    options?.signal?.throwIfAborted();
    if (this.lazy) {
      return this.lazyEngine().getMemberWriteType(
        componentId,
        memberName,
        options
      );
    }

    const record = this.view?.byDeclarationId(componentId);
    const reference = record?.members.find(
      (member) => member.memberName === memberName
    )?.writeType;
    const field = record ? findProperty(record, memberName) : undefined;
    if (!reference || !field) {
      return undefined;
    }

    const text = await this.engine.getTypeText(reference, options);
    return {text, reference};
  }

  async getTypeAtPosition(
    fileName: string,
    position: number,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    this.ensureActive();
    return this.engine.getTypeAtPosition(fileName, position, options);
  }

  async getTypeAtRange(
    fileName: string,
    range: SourceRange,
    options?: DiscoveryOperationOptions
  ): Promise<SemanticReference | undefined> {
    this.ensureActive();
    return this.engine.getTypeAtRange(fileName, range, options);
  }

  isProjectSourceFile(fileName: string): boolean {
    this.ensureActive();
    return this.engine.isProjectSourceFile(fileName);
  }

  async validateProjectSourceFile(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    this.ensureActive();
    return this.engine.validateProjectSourceFile(fileName, options);
  }

  async extractTaggedTemplates(
    fileName: string,
    options?: DiscoveryOperationOptions
  ): Promise<TaggedTemplateRecord[]> {
    this.ensureActive();
    return this.engine.extractTaggedTemplates(fileName, options);
  }

  async getTypeText(
    reference: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<string> {
    this.ensureActive();
    return this.engine.getTypeText(reference, options);
  }

  async isAssignable(
    source: SemanticReference,
    target: SemanticReference,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    this.ensureActive();
    return this.semantics.isAssignable(source, target, options);
  }

  async isAssignableToMember(
    source: SemanticReference,
    record: WebComponentRecord,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<boolean> {
    this.ensureActive();
    return this.semantics.isAssignableToMember(
      source,
      record,
      memberName,
      options
    );
  }

  async getTimingInfo(): Promise<DiscoveryTimingInfo> {
    this.ensureActive();
    return this.engine.getTimingInfo();
  }

  async resetTimingInfo(): Promise<void> {
    this.ensureActive();
    return this.engine.resetTimingInfo();
  }

  current(): RegistryView | undefined {
    return this.disposed ? undefined : this.view;
  }

  dispose(): Promise<void> {
    if (this.closing) return this.closing;
    this.disposed = true;
    releaseResults(this);
    const release = () => this[projectContext].dispose();
    return (this.closing = this.beforeDispose
      ? this.beforeDispose().then(release)
      : release());
  }

  private apply(
    result: DiscoveryResult,
    options?: DiscoveryOperationOptions
  ): RegistryView {
    options?.signal?.throwIfAborted();
    const current = this.view;
    if (current && current.generation === result.generation) return current;

    // An earlier committed mutation may finish cleanup after a later refresh.
    // Return its own evidence without rolling back the active view.
    const view = successorView(result, this.latest);
    if (!current || result.generation > current.generation) this.latest = view;
    return view;
  }

  private lazyEngine(): LazyDiscoverySession {
    if (!this.lazy) {
      throw new Error('This registry session is not lazy');
    }
    return this.engine as LazyDiscoverySession;
  }

  private resolveMemberType(
    componentId: string,
    memberName: string,
    options?: DiscoveryOperationOptions
  ): Promise<MemberTypeQuery | undefined> {
    if (this.lazy) {
      return this.lazyEngine().getMemberType(componentId, memberName, options);
    }
    const record = this.view?.byDeclarationId(componentId);
    const semantics = record?.members.find(
      (member) => member.memberName === memberName
    );
    const field = record ? findProperty(record, memberName) : undefined;
    if (!semantics?.type || !field?.type) {
      return Promise.resolve(undefined);
    }
    return Promise.resolve({text: field.type.text, reference: semantics.type});
  }

  private ensureActive(): void {
    if (this.disposed) {
      throw new Error('Registry session is disposed');
    }
  }
}
