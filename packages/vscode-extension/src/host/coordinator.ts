import {
  EditorWork,
  type FeatureKind,
  type FeatureWork,
  type StartupWait,
} from './work.js';
import {
  type DiscoveryOptions,
  type LazyRegistrySession,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerAnalysis,
  type Feature,
  type ServerHost,
} from './server-analysis.js';
import {Uri, window, type TextDocument, type Disposable} from 'vscode';
import {FirstPublication} from './feature-startup.js';
import {statSync} from 'node:fs';
import {dirname, sep} from 'node:path';

import {
  affected,
  activeInputs,
  diskVersion,
  includesSource,
  maySelectSource,
  observedPaths,
  physicalPath,
  pathKey,
  unchangedDirectoryLink,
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
import type {NameAnswer} from './editor-changes.js';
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
  private readonly work: EditorWork;
  private readonly server: ServerAnalysis | undefined;
  private readonly host: ServerHost | undefined;
  private readonly router: ProjectRouter;
  private readonly deferredInputs = new Set<string>();
  readonly firstPublication = new FirstPublication();
  private focus = 0;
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
    this.work = new EditorWork(this.logger, this.host?.connection);
    this.createSession =
      options.createSession ??
      (() => {
        throw new Error('A project session provider is required.');
      });
    this.tracker = new DocumentTracker({
      opened: this.opened.bind(this),
      changed: this.changed.bind(this),
      untracked: this.untracked.bind(this),
      saved: this.saved.bind(this),
      closed: this.closed.bind(this),
    });
    this.scheduler = new AnalysisScheduler({
      settings: () => this.settings,
      isDisposed: () => this.disposed,
      execute: async (runtime, request) => {
        const revision = runtime.revision;
        try {
          await this.registry.admit(runtime, () =>
            this.work.analysis(runtime, () => this.execute(runtime, request))
          );
        } finally {
          this.firstPublication.settled(runtime, revision);
        }
      },
      independent: (runtime, admission) =>
        !!this.server && (!admission || !this.registry.needsEviction(runtime)),
      logger: this.logger,
    });
    const acceptance = new RunAcceptance({
      tracker: this.tracker,
      isDeferred: (uri) => this.deferredInputs.has(uri),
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
      new ServerAnalysis(options.server, acceptance, this.logger, this.work);
    if (this.server) {
      this.server.startupReady = (runtime) =>
        this.firstPublication.scheduled(runtime);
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
      router: {associate: (document) => this.work.route(document, this.router)},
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
      const document = editor && this.tracker.get(editor.document.uri);
      if (document) void this.activate(document);
      else this.focus++;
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
      this.server.watches = new ProjectWatches((file, structural, directory) =>
        this.external(file, structural, directory)
      );
    this.tracker.initialize();
    const active = window.activeTextEditor;
    if (active && !this.server) {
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
    this.firstPublication.dispose();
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

  initialOwner(uri: Uri) {
    const document = this.tracker.get(uri);
    return document && this.registry.runtimeFor(document);
  }

  promoteInitial(document: TextDocument, runtime: ProjectRuntime) {
    const current = this.tracker.get(document.uri);
    if (
      !current ||
      current.version !== document.version ||
      this.settings.trigger !== 'onType' ||
      runtime.deferred ||
      !runtime.resident ||
      this.registry.runtimeFor(current) !== runtime ||
      !this.firstPublication.has(current.uri)
    )
      return;
    this.scheduler.promote(runtime);
  }

  starting(document: TextDocument) {
    if (!this.server || this.disposed || !isInput(document)) return false;
    const tracked = this.tracker.get(document.uri);
    if (!tracked)
      return window.visibleTextEditors.some(
        (editor) => editor.document === document
      );
    if (!this.firstPublication.has(tracked.uri)) return false;
    const runtime = this.registry.runtimeFor(tracked);
    return !runtime || (runtime.resident && !runtime.deferred);
  }

  private opened(document: TrackedDocument): void {
    this.logger.verbose('document.opened', this.documentFields(document));
    if (this.server) {
      if (isInput(document)) this.firstPublication.open(document.uri);
      this.reconcile(document, 'open');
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

  private untracked(file: string): void {
    if (!this.server || this.disposed) return;
    for (const runtime of this.runtimes.values()) {
      if (!runtime.resident || !runtime.openFiles.size) continue;
      const contributes = activeInputs(runtime).some((input) =>
        includesSource(input, file)
      );
      if (!contributes) continue;
      // Preserve an existing deadline or eligible in-flight request. A hidden
      // model alone neither schedules work nor becomes an analysis root.
      const running = runtime.controller && !runtime.controller.signal.aborted;
      this.invalidate(runtime, false);
      runtime.hiddenChange = true;
      if (running && !runtime.pending && !runtime.deferred)
        this.scheduler.schedule(runtime, true);
    }
  }

  private changed(document: TrackedDocument): void {
    this.logger.verbose('document.changed', this.documentFields(document));
    if (this.server) {
      const defer = this.settings.trigger === 'onSave';
      const event = this.work.event('edit', document, defer);
      const routing =
        event && !this.associations.has(document.uri) && isInput(document)
          ? this.work.pendingOwner(document, event)
          : undefined;
      if (defer) this.deferredInputs.add(document.uri);
      for (const runtime of this.runtimes.values()) {
        if (!runtime.resident || !this.contributes(runtime, document)) continue;
        this.invalidate(runtime, defer, document);
        runtime.deferred = defer;
        this.work.note(runtime, event, routing);
        if (defer) this.firstPublication.settled(runtime, runtime.revision);
        else {
          this.scheduler.schedule(runtime, false);
          this.firstPublication.scheduled(runtime);
        }
      }
      if (!defer && !this.associations.has(document.uri) && isInput(document)) {
        void this.associate(document).then(() => {
          const runtime = this.registry.runtimeFor(document);
          if (runtime) this.work.finishRouting(document, runtime);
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
      this.reconcile(document, 'save');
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
    this.firstPublication.close(document.uri);
    this.work.finishRouting(document);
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
      this.reconcile(document, 'close');
      return;
    }
    this.invalidateResidents(true);
    this.scheduleResidents(true);
  }

  private contributes(runtime: ProjectRuntime, doc: TrackedDocument): boolean {
    return runtime.openFiles.has(doc.uri) || affected(runtime, doc.fileName);
  }

  /** A tracked open, save or close admits all outstanding deferred changes. */
  private reconcile(
    doc: TrackedDocument,
    action: 'open' | 'save' | 'close'
  ): void {
    const event = this.work.event(action, doc);
    const closed = action === 'close';
    const saved = action === 'save';
    this.deferredInputs.clear();
    const scheduled = new Set<ProjectRuntime>();
    for (const runtime of this.runtimes.values()) {
      const deferred = runtime.deferred;
      runtime.deferred = false;
      if (!runtime.resident || (!deferred && !this.contributes(runtime, doc)))
        continue;
      const trigger = this.contributes(runtime, doc)
        ? doc
        : runtime.pendingEdit &&
          this.tracker.get(Uri.parse(runtime.pendingEdit.before.uri));
      this.invalidate(runtime, true, saved ? trigger : undefined);
      this.work.note(runtime, event);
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
          this.work.note(owner, event);
          scheduled.add(owner);
        }
        if (owner) {
          this.work.finishRouting(doc, owner);
          if (action === 'open') {
            if (this.hasDeferred(owner)) owner.deferred = true;
            if (
              window.activeTextEditor?.document.uri.toString(true) === doc.uri
            )
              this.registry.activate(owner);
            this.firstPublication.associated(doc.uri);
          }
        } else this.firstPublication.close(doc.uri);
      }
      for (const runtime of scheduled) {
        if (
          !runtime.resident ||
          this.runtimes.get(runtime.association.key) !== runtime
        )
          continue;
        if (this.hasDeferred(runtime)) runtime.deferred = true;
        if (runtime.deferred)
          this.firstPublication.settled(runtime, runtime.revision);
        else if (runtime.openFiles.size) this.scheduler.schedule(runtime, true);
      }
    };
    if (closed) {
      admit();
      return;
    }
    void this.associate(doc).then(admit);
  }

  private hasDeferred(runtime: ProjectRuntime): boolean {
    return (
      this.deferredInputs.size > 0 &&
      this.tracker
        .documents()
        .some(
          (doc) =>
            this.deferredInputs.has(doc.uri) && this.contributes(runtime, doc)
        )
    );
  }

  private async activate(document: TrackedDocument): Promise<void> {
    const focus = ++this.focus;
    await this.associate(document);
    if (
      focus !== this.focus ||
      this.disposed ||
      this.tracker.get(Uri.parse(document.uri))?.lifetime !== document.lifetime
    )
      return;
    const key = this.associations.get(document.uri);
    if (key) {
      const runtime = this.runtimes.get(key);
      if (runtime) {
        if (this.server && this.hasDeferred(runtime)) runtime.deferred = true;
        this.registry.activate(runtime);
        if (this.server && runtime.deferred) return;
        // Focusing an existing tab adds no input and does not invalidate
        // a lease that is already being checked.
        if (this.server && runtime.pending) {
          this.scheduler.promote(runtime);
          return;
        }
        if (
          this.server &&
          runtime.controller &&
          !runtime.controller.signal.aborted
        )
          return;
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

  private invalidate(
    runtime: ProjectRuntime,
    stopTimers: boolean,
    edit?: TrackedDocument
  ): void {
    runtime.controller?.abort();
    this.server?.invalidate(runtime, edit, this.settings.debounceMs);
    runtime.revision++;
    if (stopTimers) this.scheduler.cancel(runtime);
  }

  private invalidateResidents(stopTimers: boolean): void {
    for (const runtime of this.runtimes.values())
      if (runtime.resident) this.invalidate(runtime, stopTimers);
  }

  beginFeature(
    uri: Uri,
    kind: FeatureKind,
    version: number,
    offset: number,
    wait?: StartupWait
  ) {
    if (!this.logger.debugEnabled) return;
    const doc = this.tracker.get(uri);
    return this.work.feature(
      doc && this.registry.runtimeFor(doc),
      kind,
      uri.fsPath,
      version,
      offset,
      wait
    );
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
      !!this.server?.live(run);
  }

  // Avoid promoting scheduled analysis on common triggers in ordinary source.
  mayContainTemplate(uri: Uri, offset: number) {
    const doc = this.tracker.get(uri);
    if (!doc || offset <= 0) return false;
    const {text} = doc;
    const last = text.lastIndexOf('`', offset - 1);
    if (last < 0) return false;
    const runtime = this.registry.runtimeFor(doc);
    const evidence = runtime?.published.get(doc.fileName);
    const baseline = (
      runtime?.acceptedRun?.versions ?? runtime?.pendingEdit?.prior.accepted
    )?.get(doc.uri);
    if (!evidence || !baseline || baseline.lifetime !== doc.lifetime)
      return true;
    // Another module can start re-exporting a recognised tag even when
    // this document has exactly the same text.
    if (text === baseline.text && !runtime?.stale) {
      return evidence.templates.some(
        (range) =>
          range.start < offset &&
          (offset < range.end ||
            (offset === range.end && text[offset - 1] !== '`'))
      );
    }
    // A previous closing delimiter is only decisive while its *entire*
    // prefix is intact. A new backtick or an enclosing template revokes it.
    if (
      last + 1 >= baseline.text.length ||
      !evidence.templates.some(
        (range) =>
          range.end === last + 1 && text.indexOf('`', range.start) < last
      ) ||
      evidence.templates.some(
        (range) => range.start < last && range.end > last + 1
      )
    )
      return true;
    return !text.startsWith(baseline.text.slice(0, last + 1));
  }

  /** Cheap eligibility only. The live markup query still verifies the exact
   * name, kind and span before an automatic list may be opened. */
  canStartBinding(uri: Uri, start: number) {
    const doc = this.tracker.get(uri);
    const runtime = doc && this.registry.runtimeFor(doc);
    if (
      !doc ||
      !runtime?.resident ||
      runtime.deferred ||
      (this.settings.trigger === 'onSave' &&
        (runtime.stale ||
          runtime.acceptedRun?.versions.get(doc.uri)?.version !== doc.version))
    )
      return false;
    // A structural edit can invalidate all provider answers while the
    // caret is still inside a known tag. The old span is only a hint to
    // request a new list. It never authorizes serving the old one.
    const evidence = runtime.published.get(doc.fileName);
    if (!runtime.openFiles.has(doc.uri) || !this.mayContainTemplate(uri, start))
      return false;
    if (evidence) {
      const delta = doc.text.length - evidence.sourceLength;
      if (
        evidence.segments.some(
          (segment) =>
            segment.start + Math.min(delta, 0) <= start &&
            start <= segment.end + Math.max(delta, 0)
        )
      )
        return true;
    }
    // A first template or a new tag re-export has no previous mappings.
    // Ask only about a plausible opening tag in the current literal.
    if (!runtime.stale) return false;
    const opening = doc.text.lastIndexOf('<', start - 1);
    return (
      opening > doc.text.lastIndexOf('`', start - 1) &&
      /^<[\p{L}_$][\p{L}\d_:.$-]*\s/u.test(doc.text.slice(opening, start))
    );
  }

  async completion(
    uri: Uri,
    version: number,
    offset: number,
    signal: AbortSignal,
    wait?: StartupWait
  ) {
    const trace = this.beginFeature(uri, 'completion', version, offset, wait);
    const doc = this.tracker.get(uri);
    if (
      !doc ||
      doc.version !== version ||
      signal.aborted ||
      this.disposed ||
      !isInput(doc)
    ) {
      trace?.finish(signal.aborted ? 'cancelled' : 'stale');
      return;
    }
    const runtime = this.registry.runtimeFor(doc);
    if (!runtime?.resident || runtime.deferred) {
      trace?.finish(runtime?.deferred ? 'deferred' : 'skipped');
      return;
    }

    const edit = runtime.pendingEdit;
    const early = Promise.withResolvers<NameAnswer>();
    let delivered = false;
    const cancel =
      edit && runtime.openFiles.has(doc.uri)
        ? edit.request({
            fileName: doc.fileName,
            signal,
            offset,
            resolve(answer) {
              delivered = true;
              if (trace) trace.mode = 'prepared';
              early.resolve(answer);
            },
          })
        : undefined;
    try {
      // Promote the shared run once. Unsupported positions and new receivers
      // use the ordinary accepted query on the same ordered project queue.
      const published = this.feature(
        uri,
        version,
        signal,
        async (project, combined) => {
          if (delivered) return;
          const items = await project.templates.complete(doc.fileName, offset, {
            signal: combined,
          });
          const current = this.featureGuard(uri);
          return {
            items,
            valid: () =>
              current() &&
              project.templates.isMarkupDocumentationCurrent(items),
          };
        },
        trace
      );
      const answer = await (cancel
        ? Promise.race([early.promise, published])
        : published);
      if (!signal.aborted && answer?.valid()) {
        trace?.finish(
          answer.items.length ? 'returned' : 'empty',
          answer.items.length
        );
        return answer;
      }
      trace?.finish(signal.aborted ? 'cancelled' : 'stale');
      return;
    } catch (error) {
      trace?.finish(signal.aborted ? 'cancelled' : 'failed');
      throw error;
    } finally {
      cancel?.();
    }
  }

  /** A deferred owner still owns the request. Let feature reject it so
   * stylesheet queries cannot reopen that project and bypass onSave. */
  configuredFeature(config: string, folder: string, signal: AbortSignal) {
    const target = physicalPath(config);
    const runtime = [...this.runtimes.values()].find((candidate) => {
      const association = candidate.association;
      return (
        candidate.resident &&
        association.workspaceFolder === folder &&
        association.configFileName &&
        physicalPath(association.configFileName) === target
      );
    });
    const document =
      runtime &&
      this.tracker
        .documents()
        .find((item) => runtime.openFiles.has(item.uri) && isInput(item));
    if (!document) return;
    return <T>(operation: Feature<T>) =>
      this.feature(
        Uri.parse(document.uri),
        document.version,
        signal,
        operation
      );
  }

  async feature<T>(
    uri: Uri,
    version: number,
    signal: AbortSignal,
    operation: Feature<T>,
    trace?: FeatureWork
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
    if (!runtime?.resident || runtime.deferred || !isInput(document)) {
      trace?.finish(runtime?.deferred ? 'deferred' : 'skipped');
      return;
    }
    let valid: (() => boolean) | undefined;
    if (runtime.hiddenChange && !runtime.controller && !runtime.pending)
      this.scheduler.schedule(runtime, true);
    const revision = runtime.revision;
    runtime.pendingEdit?.promote();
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
        const run = () => server.feature(runtime, signal, operation);
        const value = await (trace ? trace.execute(run) : run());
        valid = this.featureGuard(uri);
        return value;
      } catch (error) {
        if (
          !signal.aborted &&
          !this.disposed &&
          !runtime.stale &&
          runtime.revision === revision
        ) {
          trace?.finish('failed');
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

    // A local refresh already verifies every owner on its canonical lease.
    if (this.host && !runtime.pendingEdit) {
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

  private external(
    file: string,
    structural: boolean,
    directory?: string
  ): void {
    if (!this.server || this.disposed) return;
    const key = pathKey(file);
    const physical = physicalPath(file);
    const tracked = this.tracker
      .documents()
      .find(
        (doc) =>
          doc.fileName === file || physicalPath(doc.fileName) === physical
      );
    const config = /(^|[\\/])(?:ts|js)config[^\\/]*\.json$/i.test(file);
    const manifest = /(^|[\\/])package\.json$/i.test(file);
    const source = /\.[cm]?[jt]sx?$/i.test(file);
    for (const runtime of this.runtimes.values()) {
      if (!runtime.resident || !runtime.openFiles.size) continue;
      const inputs = activeInputs(runtime);
      const keys = new Set([key]);
      let link = false;
      const observedSources = new Set<string>();
      const lookupAliases = new Set<string>();
      for (const input of inputs) {
        const observed =
          runtime.watches?.inputs === input
            ? runtime.watches.paths
            : observedPaths(input);
        // An event can introduce a link that did not exist when the
        // directory watch was created. Its new target does not establish
        // prior membership or prove that this was a duplicate save.
        const alias = observed.links.get(key);
        const target =
          alias?.target ?? (tracked ? observed.target(key) : undefined);
        if (
          target !== undefined &&
          (!tracked || target !== physical) &&
          (!alias || !unchangedDirectoryLink(file, physical, alias))
        )
          link = true;
        for (const name of observed.sourceNames(key)) observedSources.add(name);
        if (structural && source)
          for (const alias of observed.lookupAliases(file))
            if (maySelectSource(input, dirname(alias), alias))
              lookupAliases.add(alias);
        for (const alias of observed.supplemental.get(key) ?? [])
          keys.add(pathKey(alias));
      }
      // A save may notify both the lexical and physical names. Retargeting
      // an observed link to an open file also matches the tracked target,
      // but it invalidates the previous input even if that file did not change.
      const matches = (path: string) => keys.has(pathKey(path));
      const metadata = inputs.some((input) =>
        input.metadataFiles?.some(matches)
      );
      const resolution = inputs.some(
        (input) =>
          input.configResolutionFiles?.some(matches) ||
          input.resolutionFiles?.some(
            (path) =>
              matches(path) || (manifest && key.startsWith(pathKey(path) + sep))
          )
      );
      const known = observedSources.size > 0;
      // Opening the tab in another project does not cover a new glob
      // match here. Only suppress a save for an already observed input.
      if (
        tracked &&
        !link &&
        (known || metadata || resolution || runtime.openFiles.has(tracked.uri))
      )
        continue;
      const removed = runtime.removedSources.has(file);
      // A watch can report the physical target after a link has disappeared.
      // TS7 checks configuration by its program name, including aliases.
      const configs = new Set<string>();
      const changedConfig = (path: string) => {
        if (matches(path) || (link && pathKey(path).startsWith(key + sep)))
          configs.add(path);
      };
      for (const input of inputs) {
        if (input.configFileName) changedConfig(input.configFileName);
        for (const path of input.extendedConfigs) {
          changedConfig(path);
          if (matches(path + '.json')) configs.add(path + '.json');
        }
      }
      const packageScope =
        manifest &&
        (!inputs.length ||
          inputs.some(
            (input) =>
              observedPaths(input).paths.has(file) ||
              input.sources.some((name) =>
                pathKey(name).startsWith(pathKey(dirname(file)) + sep)
              )
          ));
      // Only a stable, complete observation can exclude a structural
      // source event. Each resident can have a different search area.
      const relevantSource = () =>
        source &&
        (structural
          ? !directory ||
            !inputs.length ||
            runtime.stale ||
            runtime.externalSources.has(file) ||
            lookupAliases.size > 0 ||
            inputs.some((input) => maySelectSource(input, directory, file))
          : affected(runtime, file));
      // Directory subscriptions also report arbitrary build products. Only
      // files that can affect the project participate in reconciliation.
      if (
        !metadata &&
        !resolution &&
        !known &&
        !removed &&
        !configs.size &&
        !config &&
        !packageScope &&
        !link &&
        !relevantSource()
      )
        continue;
      const accepted = runtime.diskVersions.get(file);
      if (
        !link &&
        (!runtime.stale || runtime.pendingEdit) &&
        accepted &&
        diskVersion(file) === accepted
      )
        continue;

      this.invalidate(runtime, false);
      if (this.logger.debugEnabled)
        this.work.note(
          runtime,
          this.work.event('disk', {fileName: file, version: 0, isDirty: false})
        );
      if (
        structural ||
        config ||
        configs.size ||
        resolution ||
        packageScope ||
        link
      )
        runtime.structuralChange = true;
      if (source && structural && (!known || lookupAliases.size)) {
        runtime.resolutionChanges.add(file);
        for (const alias of lookupAliases) runtime.resolutionChanges.add(alias);
      }
      if (resolution || link || packageScope) {
        runtime.resolutionChanges.add(file);
        for (const input of inputs)
          for (const path of input.resolutionFiles ?? [])
            if (matches(path)) runtime.resolutionChanges.add(path);
      }
      if (link) {
        // A directory replacement can be the only event. Revalidate each
        // known source behind it even if the server still uses the same path.
        for (const input of inputs) {
          for (const name of input.sources) {
            if (pathKey(name).startsWith(key + sep)) {
              runtime.restoreFiles.add(name);
              runtime.externalSources.add(name);
            }
          }
        }
      }
      for (const name of configs)
        if (regularOrMissing(name)) runtime.restoreFiles.add(name);
      if (
        ((source && !metadata && !resolution) || known || removed) &&
        regularOrMissing(file)
      ) {
        for (const name of known ? observedSources : [file]) {
          runtime.restoreFiles.add(name);
          if (known || removed) runtime.externalSources.add(name);
        }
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

function isInput(document: Pick<TrackedDocument, 'fileName'>): boolean {
  return !/(^|[\\/])node_modules[\\/]|\.d\.[cm]?ts$/i.test(document.fileName);
}

function regularOrMissing(file: string) {
  try {
    const stat = statSync(file, {throwIfNoEntry: false});
    return !stat || stat.isFile();
  } catch {
    // Surface a real I/O error during synchronization.
    return true;
  }
}
