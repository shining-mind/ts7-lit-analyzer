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

import {AnalysisScheduler} from './analysis-scheduler.js';
import {DocumentTracker, type TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {ProjectRuntime} from './project-runtime.js';
import type {ProjectRuntimeExecutionContext} from './project-runtime.js';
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
  private deferred = false;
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
      execute: this.execute.bind(this),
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
    this.registry = new ProjectAssociationRegistry({
      invalidate: (runtime) => this.server?.invalidate(runtime),
      router: options.router,
      logger: this.logger,
      isDisposed: () => this.disposed,
      maxResidentProjects: () => this.settings.maxResidentProjects,
      clearTimers: (runtime) => this.scheduler.clearTimers(runtime),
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
    if (this.server) {
      this.invalidateResidents(true);
      this.deferred =
        settings.trigger === 'onSave' &&
        this.tracker.dirtyDocuments().length > 0;
      if (!this.deferred) this.scheduleResidents(true);
      return;
    }
    if (
      previous.trigger !== settings.trigger &&
      settings.trigger === 'onSave'
    ) {
      for (const runtime of this.runtimes.values()) {
        this.scheduler.clearTimers(runtime);
        runtime.pending = false;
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
          pending: runtime.pending,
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
    this.activeSubscription.dispose();
    this.tracker.dispose();
    this.invalidateResidents(true);
    for (const runtime of this.runtimes.values()) {
      this.scheduler.clearTimers(runtime);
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
      this.deferred = false;
      this.invalidateResidents(true);
    }
    void this.associate(document).then(() => {
      if (
        this.deferred ||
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
      this.deferred = this.settings.trigger === 'onSave';
      this.invalidateResidents(this.deferred);
      if (!this.deferred) {
        if (this.associations.has(document.uri)) this.scheduleResidents(false);
        else
          void this.associate(document).then(() => {
            if (!this.deferred && !this.disposed) this.scheduleResidents(false);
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
      this.deferred = false;
      this.invalidateResidents(true);
      void this.associate(document).then(() => {
        if (!this.deferred) this.scheduleResidents(true);
      });
      return;
    }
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
      this.deferred = false;
      this.invalidateResidents(true);
      if (previous && !previous.openFiles.size) {
        previous.resident = false;
        this.runtimes.delete(previous.association.key);
        void this.scheduler.serialize(() => previous.release()).catch(() => {});
      }
    }
    this.scheduleResidents(true);
  }

  private async activate(document: TrackedDocument): Promise<void> {
    await this.associate(document);
    if (
      this.disposed ||
      this.deferred ||
      this.tracker.get(Uri.parse(document.uri))?.lifetime !== document.lifetime
    )
      return;
    const key = this.associations.get(document.uri);
    if (key) {
      const runtime = this.runtimes.get(key);
      if (runtime) {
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

  private invalidateResidents(stopTimers: boolean): void {
    for (const runtime of this.runtimes.values()) {
      if (!runtime.resident) continue;
      runtime.controller?.abort();
      this.server?.invalidate(runtime);
      runtime.revision++;
      if (stopTimers) {
        this.scheduler.clearTimers(runtime);
        runtime.pending = false;
        runtime.due = false;
      }
    }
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
      this.deferred ||
      signal.aborted ||
      document.version !== version
    )
      return;
    const runtime = this.registry.runtimeFor(document);
    if (!runtime?.resident || !isInput(document)) return;
    const revision = runtime.revision;
    if (runtime.pending) {
      runtime.due = true;
      this.scheduler.enqueue(runtime);
    }
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    const work = this.scheduler.serialize(async () => {
      if (
        this.deferred ||
        this.disposed ||
        signal.aborted ||
        runtime.revision !== revision ||
        this.tracker.get(uri)?.lifetime !== document.lifetime ||
        this.registry.runtimeFor(document) !== runtime
      )
        return;
      try {
        return await server.feature(runtime, signal, operation);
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
    });
    // The native request may outlive both the editor request and its server.
    // Keep draining it on the queue without blocking the provider response.
    const cancelled = Promise.withResolvers<undefined>();
    const cancel = () => cancelled.resolve(undefined);
    signal.addEventListener('abort', cancel, {once: true});
    try {
      return await Promise.race([work, cancelled.promise]);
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
      if (runtime.resident) {
        this.scheduler.schedule(runtime, immediate);
      }
    }
  }

  private async execute(runtime: ProjectRuntime): Promise<void> {
    if (this.disposed || !runtime.resident || !runtime.due) {
      runtime.pending = false;
      return;
    }
    const scheduledRevision = runtime.revision;
    await this.registry.makeResident(runtime);
    if (scheduledRevision !== runtime.revision || this.disposed || !runtime.due)
      return;
    if (this.host) {
      if (!runtime.resident || this.deferred || !this.host.current()) {
        runtime.pending = false;
        return;
      }
      const revision = runtime.revision;
      for (const uri of runtime.openFiles) {
        const document = this.tracker.get(Uri.parse(uri));
        if (!document) continue;
        try {
          const selected = await this.router.associate(document);
          if (
            revision !== runtime.revision ||
            this.disposed ||
            !this.host.current()
          )
            return;
          if (selected.key !== runtime.association.key) {
            this.registry.forget(uri);
            if (!runtime.openFiles.size) {
              runtime.resident = false;
              runtime.pending = false;
              this.runtimes.delete(runtime.association.key);
              await runtime.release();
            }
            this.opened(document);
            return;
          }
        } catch (error) {
          if (revision === runtime.revision && !this.disposed) {
            runtime.pending = false;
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

  refreshProjects(): void {
    if (!this.server || this.disposed) return;
    this.invalidateResidents(true);
    if (!this.deferred) this.scheduleResidents(true);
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
