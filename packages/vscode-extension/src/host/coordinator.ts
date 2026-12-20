import {
  type DiscoveryOptions,
  type LazyRegistrySession,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerAnalysis,
  type Feature,
  type ServerHost,
} from './server-analysis.js';
import {Uri, window, type Disposable} from 'vscode';

import {
  affected,
  diskVersion,
  includesSource,
  pathKey,
} from './project-inputs.js';
import {ProjectWatches} from './project-watches.js';
import {AnalysisScheduler} from './analysis-scheduler.js';
import {DocumentTracker, type TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {
  PendingAnalysis,
  ProjectRuntime,
  ProjectRuntimeExecutionContext,
} from './project-runtime.js';
import {ProjectRunExecutor} from './project-run-executor.js';
import type {ProjectRouter} from './project-router.js';
import {ProjectAssociationRegistry} from './project-association-registry.js';
import {RunAcceptance} from './run-acceptance.js';

export type {CoordinatorLogger} from './logging.js';

export interface CoordinatorSettings {
  trigger: 'onType' | 'onSave';
  debounceMs: number;
  maxWaitMs: number;
  maxResidentProjects: number;
  collectTiming: boolean;
}

export interface RuntimeDiagnostic {
  key: string;
  kind: 'configured' | 'inferred';
  resident: boolean;
  pending: boolean;
  stale: boolean;
  revision: number;
  acceptedRevision: number;
  generation?: number;
  snapshotId?: string;
  componentCount?: number;
  retainedViewCount: number;
  overlayBytes: number;
  openFiles: readonly string[];
  error?: string;
}

export interface OrchestrationDiagnostic {
  documents: readonly {
    uri: string;
    version: number;
    isDirty: boolean;
    projectKey?: string;
  }[];
  runtimes: readonly RuntimeDiagnostic[];
  executing: boolean;
}

export interface CoordinatorOptions {
  router: ProjectRouter;
  server?: ServerHost;
  settings: CoordinatorSettings;
  logger?: CoordinatorLogger;
  createSession?(
    options: DiscoveryOptions & {eagerness: 'lazy'}
  ): Promise<LazyRegistrySession>;
}

const silentLogger: CoordinatorLogger = {
  normal() {},
  verbose() {},
  debug() {},
  error() {},
};

/**
 * Mediates document events, project routing, scheduling, and per-project
 * execution without implementing analyzer semantics.
 */
export class EditorAnalysisCoordinator implements Disposable {
  private readonly logger: CoordinatorLogger;
  private readonly server: ServerAnalysis | undefined;
  private readonly host: ServerHost | undefined;
  private readonly router: ProjectRouter;
  private readonly deferredInputs = new Set<string>();
  private readonly lifetime = new AbortController();
  private readonly createSession: (
    options: DiscoveryOptions & {eagerness: 'lazy'}
  ) => Promise<LazyRegistrySession>;
  private readonly tracker: DocumentTracker;
  private readonly activeSubscription: Disposable;
  private readonly registry: ProjectAssociationRegistry;
  private readonly scheduler: AnalysisScheduler;
  private readonly executor: ProjectRunExecutor;
  private readonly savedDocuments = new Map<string, TrackedDocument>();
  private settings: CoordinatorSettings;
  private disposed = false;

  constructor(options: CoordinatorOptions) {
    this.settings = options.settings;
    this.host = options.server;
    this.router = options.router;
    this.logger = options.logger ?? silentLogger;
    this.createSession =
      options.createSession ??
      (() => {
        throw new Error('A project session provider is required.');
      });
    this.tracker = new DocumentTracker({
      opened: this.opened.bind(this),
      changed: this.changed.bind(this),
      saved: this.saved.bind(this),
      closed: this.closed.bind(this),
    });
    this.scheduler = new AnalysisScheduler({
      settings: () => this.settings,
      isDisposed: () => this.disposed,
      execute: (runtime, request) =>
        this.registry.admit(runtime, () => this.execute(runtime, request)),
      independent: (runtime, admission) =>
        !!this.server && (!admission || !this.registry.needsEviction(runtime)),
      logger: this.logger,
    });
    const acceptance = new RunAcceptance({
      tracker: this.tracker,
      owns: (runtime) =>
        (!this.host || this.host.current()) &&
        this.runtimes.get(runtime.association.key) === runtime &&
        runtime.openFiles
          .values()
          .every(
            (uri) => this.associations.get(uri) === runtime.association.key
          ),
      isDisposed: () => this.disposed,
      logger: this.logger,
    });
    this.server =
      options.server &&
      new ServerAnalysis(options.server, acceptance, this.logger);
    if (this.server) {
      this.server.refreshDocument = (uri) => this.tracker.refresh(uri);
      this.server.reconsider = (runtime) => {
        this.invalidate(runtime, true);
        runtime.structuralChange = true;
        runtime.deferred = this.hasDeferred(runtime);
        if (!runtime.deferred) this.scheduler.schedule(runtime, true);
      };
    }
    this.registry = new ProjectAssociationRegistry({
      serverBacked: !!options.server,
      invalidate: (runtime) => this.server?.invalidate(runtime),
      router: options.router,
      logger: this.logger,
      isDisposed: () => this.disposed,
      maxResidentProjects: () => this.settings.maxResidentProjects,
      cancelPending: (runtime) => this.scheduler.cancel(runtime),
      isDocumentOpen: (document) =>
        this.tracker.get(Uri.parse(document.uri)) !== undefined &&
        this.tracker.get(Uri.parse(document.uri))?.lifetime ===
          document.lifetime,
    });
    this.executor = new ProjectRunExecutor(acceptance, this.server);
    this.activeSubscription = window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        const document = this.tracker.get(editor.document.uri);
        if (document) {
          void this.activate(document);
        }
      }
    });
  }

  private get associations(): Map<string, string> {
    return this.registry.associations;
  }

  private get runtimes(): Map<string, ProjectRuntime> {
    return this.registry.runtimes;
  }

  initialize(): void {
    if (this.server)
      this.server.watches = new ProjectWatches((file, structural) =>
        this.external(file, structural)
      );
    this.tracker.initialize();
    const active = window.activeTextEditor;
    if (active) {
      const document = this.tracker.get(active.document.uri);
      if (document) {
        void this.activate(document);
      }
    }
  }

  updateSettings(settings: CoordinatorSettings): void {
    const previous = this.settings;
    this.settings = settings;
    if (
      previous.trigger === settings.trigger &&
      previous.collectTiming === settings.collectTiming &&
      previous.maxResidentProjects === settings.maxResidentProjects
    ) {
      return;
    }

    if (this.server) {
      this.invalidateResidents(true);
      this.deferredInputs.clear();
      if (settings.trigger === 'onSave')
        for (const doc of this.tracker.dirtyDocuments())
          this.deferredInputs.add(doc.uri);
      for (const runtime of this.runtimes.values())
        runtime.deferred = this.hasDeferred(runtime);
      this.scheduleResidents(true);
      return;
    }
    if (
      previous.trigger !== settings.trigger &&
      settings.trigger === 'onSave'
    ) {
      for (const runtime of this.runtimes.values()) {
        this.scheduler.cancel(runtime);
        runtime.stale = true;
      }
    }
    if (previous.collectTiming !== settings.collectTiming) {
      for (const runtime of this.runtimes.values()) {
        runtime.revision += 1;
        runtime.controller?.abort();
        const session = runtime.session;
        runtime.session = undefined;
        runtime.appliedOverlays.clear();
        runtime.savedVersions.clear();
        runtime.stale = true;
        if (session) {
          this.scheduler.disposeSession(session);
        }
      }
      this.scheduleResidents(true);
    }
  }

  snapshot(): OrchestrationDiagnostic {
    return {
      documents: this.tracker.documents().map((document) => ({
        uri: document.uri,
        version: document.version,
        isDirty: document.isDirty,
        ...(this.associations.has(document.uri)
          ? {projectKey: this.associations.get(document.uri)!}
          : {}),
      })),
      runtimes: this.runtimes
        .values()
        .map((runtime) => ({
          key: runtime.association.key,
          kind: runtime.association.kind,
          resident: runtime.resident,
          pending: runtime.pending !== undefined,
          stale: runtime.stale,
          revision: runtime.revision,
          acceptedRevision: runtime.acceptedRevision,
          ...(runtime.view
            ? {
                generation: runtime.view.generation,
                snapshotId: runtime.view.snapshotId,
                componentCount: runtime.view.components().length,
              }
            : {}),
          retainedViewCount: runtime.view ? 1 : 0,
          overlayBytes: runtime.appliedOverlays
            .values()
            .reduce((total, text) => total + Buffer.byteLength(text), 0),
          openFiles: runtime.openFiles.values().toArray(),
          ...(runtime.error ? {error: runtime.error} : {}),
        }))
        .toArray(),
      executing: this.runtimes
        .values()
        .some((runtime) => runtime.controller !== undefined),
    };
  }

  async idle(): Promise<void> {
    await this.registry.settled();
    await this.scheduler.idle(this.runtimes);
    await this.scheduler.settled();
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lifetime.abort();
    this.server?.watches?.dispose();
    this.activeSubscription.dispose();
    this.tracker.dispose();
    this.invalidateResidents(true);
    for (const runtime of this.runtimes.values()) {
      this.scheduler.cancel(runtime);
      runtime.controller?.abort();
      runtime.resident = false;
    }
    await Promise.all([this.scheduler.settled(), this.registry.settled()]);
    await Promise.allSettled(
      [...this.runtimes.values()].map((runtime) => runtime.release())
    );
    this.logger.normal('coordinator.disposed');
  }

  private opened(document: TrackedDocument): void {
    this.logger.verbose('document.opened', this.documentFields(document));
    if (this.server) {
      this.reconcile(document);
      return;
    }
    void this.associate(document).then(() => {
      if (
        this.disposed ||
        this.tracker.get(Uri.parse(document.uri))?.lifetime !==
          document.lifetime
      )
        return;
      if (this.associations.has(document.uri))
        this.scheduleDocument(document, true);
      else this.scheduleResidents(true);
    });
  }

  private changed(document: TrackedDocument): void {
    this.logger.verbose('document.changed', this.documentFields(document));
    if (this.server) {
      const defer = this.settings.trigger === 'onSave';
      if (defer) this.deferredInputs.add(document.uri);
      for (const runtime of this.runtimes.values()) {
        if (!runtime.resident || !this.contributes(runtime, document)) continue;
        this.invalidate(runtime, defer);
        runtime.deferred = defer;
        if (!defer) this.scheduler.schedule(runtime, false);
      }
      if (!defer && !this.associations.has(document.uri) && isInput(document)) {
        void this.associate(document).then(() => {
          const runtime = this.registry.runtimeFor(document);
          if (
            runtime &&
            !runtime.deferred &&
            !runtime.pending &&
            !this.disposed
          )
            this.scheduler.schedule(runtime, false);
        });
      }
      return;
    }
    this.savedDocuments.delete(document.uri);
    void this.registry.associate(document).then(() => {
      if (this.settings.trigger === 'onSave') {
        const runtime = this.registry.runtimeFor(document);
        if (runtime) {
          runtime.stale = true;
          runtime.revision += 1;
          runtime.controller?.abort();
        }
      } else {
        this.scheduleDocument(document, false);
      }
    });
  }

  private saved(document: TrackedDocument): void {
    this.logger.verbose('document.saved', this.documentFields(document));
    if (this.server) {
      this.reconcile(document);
      return;
    }
    this.invalidateResidents(true);
    this.savedDocuments.set(document.uri, document);
    void this.registry
      .associate(document)
      .then(() => this.scheduleResidents(true));
  }

  private closed(document: TrackedDocument): void {
    this.logger.verbose('document.closed', this.documentFields(document));
    this.savedDocuments.delete(document.uri);
    const previous = this.registry.runtimeFor(document);
    this.registry.forget(document.uri);
    this.server?.close(document, this.runtimes.values());
    if (previous) previous.stale = true;
    if (this.server) {
      if (previous && !previous.openFiles.size) {
        this.invalidate(previous, true);
        previous.resident = false;
        this.runtimes.delete(previous.association.key);
        this.scheduler.retire(previous);
      }
      this.reconcile(document, true);
      return;
    }
    this.invalidateResidents(true);
    this.scheduleResidents(true);
  }

  private contributes(runtime: ProjectRuntime, doc: TrackedDocument): boolean {
    return runtime.openFiles.has(doc.uri) || affected(runtime, doc.fileName);
  }

  /** A tracked open, save or close admits all outstanding deferred changes. */
  private reconcile(doc: TrackedDocument, closed = false): void {
    this.deferredInputs.clear();
    const scheduled = new Set<ProjectRuntime>();
    for (const runtime of this.runtimes.values()) {
      const deferred = runtime.deferred;
      runtime.deferred = false;
      if (!runtime.resident || (!deferred && !this.contributes(runtime, doc)))
        continue;
      this.invalidate(runtime, true);
      scheduled.add(runtime);
    }
    const admit = () => {
      if (this.disposed) return;
      if (
        !closed &&
        this.tracker.get(Uri.parse(doc.uri))?.lifetime === doc.lifetime
      ) {
        const owner = this.registry.runtimeFor(doc);
        if (owner && !scheduled.has(owner)) {
          this.invalidate(owner, true);
          scheduled.add(owner);
        }
      }
      for (const runtime of scheduled) {
        if (
          !runtime.resident ||
          this.runtimes.get(runtime.association.key) !== runtime
        )
          continue;
        if (this.hasDeferred(runtime)) runtime.deferred = true;
        if (!runtime.deferred && runtime.openFiles.size)
          this.scheduler.schedule(runtime, true);
      }
    };
    if (closed) admit();
    else void this.associate(doc).then(admit);
  }

  private hasDeferred(runtime: ProjectRuntime): boolean {
    return this.tracker
      .documents()
      .some(
        (doc) =>
          this.deferredInputs.has(doc.uri) && this.contributes(runtime, doc)
      );
  }

  private async activate(document: TrackedDocument): Promise<void> {
    await this.associate(document);
    if (
      this.disposed ||
      this.tracker.get(Uri.parse(document.uri))?.lifetime !== document.lifetime
    )
      return;
    const key = this.associations.get(document.uri);
    if (key) {
      const runtime = this.runtimes.get(key);
      if (runtime) {
        if (this.server && (runtime.deferred || this.hasDeferred(runtime)))
          return;
        this.registry.activate(runtime);
        if (!this.server || runtime.stale || !runtime.serverProject) {
          this.scheduler.schedule(runtime, true);
        }
      }
    }
  }

  private async associate(document: TrackedDocument): Promise<void> {
    if (this.server && !isInput(document)) return;
    try {
      await this.registry.associate(document);
    } catch (error) {
      if (
        !this.disposed &&
        this.tracker.get(Uri.parse(document.uri))?.lifetime ===
          document.lifetime
      ) {
        this.logger.error('project.unavailable', {
          uri: document.uri,
          error: String(error),
        });
      }
    }
  }

  private invalidate(runtime: ProjectRuntime, stopTimers: boolean): void {
    runtime.controller?.abort();
    this.server?.invalidate(runtime);
    runtime.revision++;
    if (stopTimers) this.scheduler.cancel(runtime);
  }

  private invalidateResidents(stopTimers: boolean): void {
    for (const runtime of this.runtimes.values())
      if (runtime.resident) this.invalidate(runtime, stopTimers);
  }

  featureGuard(uri: Uri): () => boolean {
    const doc = this.tracker.get(uri);
    const runtime = doc && this.registry.runtimeFor(doc);
    const run = runtime?.acceptedRun;
    const view = runtime?.serverProject?.current();
    const revision = runtime?.revision;
    return () =>
      !!runtime &&
      !!doc &&
      !this.disposed &&
      runtime.resident &&
      !runtime.stale &&
      !runtime.deferred &&
      runtime.revision === revision &&
      this.registry.runtimeFor(doc) === runtime &&
      this.tracker.get(uri)?.lifetime === doc.lifetime &&
      !!run &&
      runtime.acceptedRun === run &&
      !run.controller.signal.aborted &&
      !!view &&
      runtime.view === view &&
      runtime.serverProject?.current() === view &&
      !!this.host?.current();
  }

  // Avoid promoting scheduled analysis on common triggers in ordinary source.
  mayContainTemplate(uri: Uri, offset: number) {
    const text = this.tracker.get(uri)?.text;
    if (!text) return false;
    const first = text.indexOf('`');
    return first >= 0 && first < offset;
  }

  async feature<T>(
    uri: Uri,
    version: number,
    signal: AbortSignal,
    operation: Feature<T>
  ): Promise<T | undefined> {
    const document = this.tracker.get(uri);
    const server = this.server;
    if (
      !document ||
      !server ||
      this.disposed ||
      signal.aborted ||
      document.version !== version
    )
      return;
    const runtime = this.registry.runtimeFor(document);
    if (!runtime?.resident || runtime.deferred || !isInput(document)) return;
    let valid: (() => boolean) | undefined;
    const revision = runtime.revision;
    this.scheduler.promote(runtime);
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    const work = this.scheduler.serialize(async () => {
      if (
        runtime.deferred ||
        this.disposed ||
        signal.aborted ||
        runtime.revision !== revision ||
        this.tracker.get(uri)?.lifetime !== document.lifetime ||
        this.registry.runtimeFor(document) !== runtime
      )
        return;
      try {
        const value = await server.feature(runtime, signal, operation);
        valid = this.featureGuard(uri);
        return value;
      } catch (error) {
        if (
          !signal.aborted &&
          !this.disposed &&
          !runtime.stale &&
          runtime.revision === revision
        ) {
          this.logger.error('feature.failed', {
            uri: document.uri,
            error: String(error),
          });
        }
        return;
      } finally {
        // Cancellation can arrive after enrichment has already advanced the view.
        if (
          !this.disposed &&
          !runtime.stale &&
          runtime.revision === revision &&
          runtime.serverProject?.current() !== runtime.view
        ) {
          server.invalidate(runtime);
          this.scheduler.schedule(runtime, true);
        }
      }
    }, runtime);
    // The native request may outlive both the editor request and its server.
    // Keep draining it on the queue without blocking the provider response.
    const cancelled = Promise.withResolvers<undefined>();
    const cancel = () => cancelled.resolve(undefined);
    signal.addEventListener('abort', cancel, {once: true});
    try {
      const result = await Promise.race([work, cancelled.promise]);
      return !signal.aborted && valid?.() ? result : undefined;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }

  private scheduleDocument(
    document: TrackedDocument,
    immediate: boolean
  ): void {
    const key = this.associations.get(document.uri);
    if (!key) {
      return;
    }
    const runtime = this.runtimes.get(key);
    if (runtime) {
      runtime.openFiles.add(document.uri);
      this.scheduler.schedule(runtime, immediate);
      this.scheduleOthers(key, immediate);
    }
  }

  private scheduleOthers(excludedKey: string, immediate: boolean): void {
    for (const runtime of this.runtimes.values()) {
      if (
        runtime.association.key !== excludedKey &&
        runtime.resident &&
        runtime.openFiles.size > 0
      ) {
        this.scheduler.schedule(runtime, immediate);
      }
    }
  }

  private scheduleResidents(immediate: boolean): void {
    for (const runtime of this.runtimes.values()) {
      if (runtime.resident && !runtime.deferred) {
        this.scheduler.schedule(runtime, immediate);
      }
    }
  }

  private async execute(
    runtime: ProjectRuntime,
    request: PendingAnalysis
  ): Promise<void> {
    const revision = runtime.revision;
    const current = () =>
      runtime.pending === request &&
      runtime.revision === revision &&
      runtime.resident &&
      !this.disposed &&
      !runtime.deferred &&
      (!this.host || this.host.current());

    await this.registry.makeResident(runtime);
    if (!current()) {
      return;
    }

    if (this.host) {
      for (const uri of runtime.openFiles) {
        const document = this.tracker.get(Uri.parse(uri));
        if (!document) {
          continue;
        }

        try {
          const selected = await this.router.associate(document);
          if (!current()) {
            return;
          }

          if (selected.key !== runtime.association.key) {
            this.host.output.clear([uri]);
            this.registry.forget(uri);
            if (!runtime.openFiles.size) {
              runtime.resident = false;
              this.scheduler.cancel(runtime);
              this.runtimes.delete(runtime.association.key);
              this.scheduler.retire(runtime);
            } else this.scheduler.schedule(runtime, true);
            this.opened(document);
            return;
          }
        } catch (error) {
          if (current()) {
            runtime.error = String(error);
            this.logger.error('project.unavailable', {
              uri,
              error: runtime.error,
            });
          }

          return;
        }
      }
    }

    await this.executor.execute(runtime, this.executionContext());
  }

  private external(file: string, structural: boolean): void {
    if (!this.server || this.disposed) return;
    const key = pathKey(file);
    const tracked = this.tracker
      .documents()
      .find((doc) => doc.fileName === file);
    // Tracked text is synchronized by editor events. Save notifications
    // must not dispatch another analysis or release deferred edits.
    if (tracked) return;

    const config = /(^|[\\/])(?:(?:ts|js)config[^\\/]*|package)\.json$/i.test(
      file
    );
    for (const runtime of this.runtimes.values()) {
      if (!runtime.resident || !runtime.openFiles.size) continue;
      const inputs = runtime.serverProject?.inputs();
      const metadata = inputs?.metadataFiles?.some(
        (path) => pathKey(path) === key
      );
      const known = inputs && includesSource(inputs, file);
      const removed = runtime.removedSources.has(file);
      const parent = inputs?.extendedConfigs.some(
        (path) => key === pathKey(path) || key === pathKey(path + '.json')
      );
      if (key.endsWith('.json') && !metadata && !known && !parent && !config)
        continue;
      // Creation or deletion can change this project's membership even
      // when another project already includes the path.
      if (
        !structural &&
        !known &&
        !removed &&
        !config &&
        !parent &&
        !affected(runtime, file)
      )
        continue;
      const accepted = runtime.diskVersions.get(file);
      if (!runtime.stale && accepted && diskVersion(file) === accepted) {
        continue;
      }

      this.invalidate(runtime, false);
      if (structural || config || parent) runtime.structuralChange = true;
      if (
        (!metadata || known) &&
        (!config || parent || key === pathKey(inputs?.configFileName ?? ''))
      ) {
        runtime.restoreFiles.add(file);
        if (known || removed) runtime.externalSources.add(file);
      }
      runtime.deferred = this.hasDeferred(runtime);
      if (runtime.deferred) {
        this.scheduler.cancel(runtime);
      } else {
        this.scheduler.schedule(runtime, false, 'disk');
      }
    }
  }

  private executionContext(): ProjectRuntimeExecutionContext {
    return {
      tracker: this.tracker,
      savedDocuments: this.savedDocuments,
      associations: this.associations,
      collectTiming: () => this.settings.collectTiming,
      isDisposed: () => this.disposed,
      logger: this.logger,
      createSession: this.createSession,
    };
  }

  private documentFields(
    document: TrackedDocument
  ): Readonly<Record<string, unknown>> {
    return {uri: document.uri, version: document.version};
  }
}

function isInput(document: TrackedDocument): boolean {
  return !/(^|[\\/])node_modules[\\/]|\.d\.[cm]?ts$/i.test(document.fileName);
}
