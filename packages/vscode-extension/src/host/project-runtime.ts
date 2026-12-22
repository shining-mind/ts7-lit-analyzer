import {
  type DiscoveryOptions,
  type LazyRegistrySession,
  type RegistryView,
} from '@ts7-lit-analyzer/analyzer-core';

import type {
  ServerProject,
  ServerProjectInputs,
  StartupMarkupQuery,
} from '@ts7-lit-analyzer/analyzer-core/server';
import type {DocumentEdit, PublishedEvidence} from './editor-changes.js';
import type {CoverageSummary} from './coverage.js';
import type {DocumentTracker, TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {HostProjectAssociation} from './project-router.js';
import type {InputSubscription} from './project-watches.js';
import type {AnalysisRun} from './run-acceptance.js';

export interface PendingAnalysis {
  due: boolean;
  cancelDebounce?: () => void;
  cancelMaxWait?: () => void;
}

export interface AcceptedRunResult {
  view: RegistryView;
  saved: readonly TrackedDocument[];
  currentFiles: ReadonlyMap<string, string>;
  durationMs: number;
}

export interface ProjectRuntimeExecutionContext {
  tracker: DocumentTracker;
  savedDocuments: ReadonlyMap<string, TrackedDocument>;
  associations: ReadonlyMap<string, string>;
  collectTiming(): boolean;
  isDisposed(): boolean;
  logger: CoordinatorLogger;
  createSession(
    options: DiscoveryOptions & {eagerness: 'lazy'}
  ): Promise<LazyRegistrySession>;
}

/**
 * Owns project-local session and overlay state. Reconciles document inputs and
 * applies views accepted by `ProjectRunExecutor`; global freshness is decided
 * by `RunAcceptance`.
 */
export class ProjectRuntime {
  association: HostProjectAssociation;
  readonly openFiles = new Set<string>();
  session: LazyRegistrySession | undefined;
  serverProject: ServerProject | undefined;
  startupMarkup: StartupMarkupQuery | undefined;
  candidateInputs: ServerProjectInputs | undefined;
  reactivating = false;
  watches: InputSubscription | undefined;
  readonly removedSources = new Set<string>();
  readonly externalSources = new Set<string>();
  deferred = false;
  structuralChange = false;
  hiddenChange = false;
  readonly resolutionChanges = new Set<string>();
  diskVersions = new Map<string, string>();
  readonly restoreFiles = new Set<string>();
  acceptedRun: AnalysisRun | undefined;
  acceptedProfileKey: string | undefined;
  profileWarning: string | undefined;
  pendingEdit: DocumentEdit | undefined;
  published = new Map<string, PublishedEvidence>();
  coverage: CoverageSummary | undefined;

  async release(): Promise<void> {
    this.reactivating = true;
    this.candidateInputs = undefined;
    this.watches?.dispose();
    this.watches = undefined;
    this.removedSources.clear();
    this.diskVersions.clear();
    this.externalSources.clear();
    this.coverage = undefined;
    this.restoreFiles.clear();
    this.structuralChange = false;
    this.hiddenChange = false;
    this.resolutionChanges.clear();
    this.view = undefined;
    await this.releaseSession();
  }

  /** Retain the immutable view for stale status while replacing the live session. */
  async releaseSession(): Promise<void> {
    const session = this.serverProject ?? this.session;
    this.session = undefined;
    this.serverProject = undefined;
    this.startupMarkup = undefined;
    this.acceptedRun = undefined;
    this.acceptedProfileKey = undefined;
    this.profileWarning = undefined;
    this.pendingEdit = undefined;
    this.published.clear();
    await session?.dispose();
  }
  appliedOverlays = new Map<string, string>();
  readonly savedVersions = new Map<string, number>();
  view: RegistryView | undefined;
  revision = 0;
  acceptedRevision = 0;
  resident = true;
  stale = true;
  pending: PendingAnalysis | undefined;
  lastUsed = Date.now();
  controller: AbortController | undefined;
  error: string | undefined;

  constructor(association: HostProjectAssociation) {
    this.association = association;
  }

  async reconcile(
    context: ProjectRuntimeExecutionContext,
    session: LazyRegistrySession,
    controller: AbortController
  ): Promise<{
    saved: readonly TrackedDocument[];
    currentFiles: Map<string, string>;
  }> {
    const dirty = context.tracker.dirtyDocuments();
    const currentFiles = new Map(
      dirty.map((document) => [document.fileName, document.text])
    );

    const removed = this.appliedOverlays
      .keys()
      .filter((fileName) => !currentFiles.has(fileName))
      .toArray();
    const overlays = dirty.map((document) => ({
      fileName: document.fileName,
      text: document.text,
      version: document.version,
    }));

    if (removed.length > 0) {
      await session.removeOverlays(removed, {signal: controller.signal});
    }

    if (overlays.length > 0) {
      await session.update(overlays, {signal: controller.signal});
    } else if (removed.length === 0) {
      await session.update([], {signal: controller.signal});
    }

    const saved = context.savedDocuments
      .values()
      .filter(
        (document) => this.savedVersions.get(document.uri) !== document.version
      )
      .toArray();

    if (saved.length > 0) {
      await session.update(
        saved.map((document) => ({
          fileName: document.fileName,
          text: document.text,
          version: document.version,
        })),
        {signal: controller.signal}
      );
      await session.removeOverlays(
        saved.map((document) => document.fileName),
        {signal: controller.signal}
      );
    }

    await session.collectScope(
      this.openFiles
        .values()
        .flatMap((uri) => {
          const document = context.tracker
            .documents()
            .find((item) => item.uri === uri);
          return document ? [document.fileName] : [];
        })
        .toArray(),
      {signal: controller.signal}
    );
    context.logger.debug('analysis.scopeCollected', {
      projectKey: this.association.key,
    });

    const current = session.current();
    const ids = current
      ? current
          .components()
          .map((component) => component.declarationEvidence.id)
      : [];

    if (ids.length > 0) {
      await session.enrich(ids, {signal: controller.signal});
      await session.materializeTypes({signal: controller.signal});
    }
    context.logger.debug('analysis.materialized', {
      projectKey: this.association.key,
    });

    return {saved, currentFiles};
  }

  /** Applies a view that `RunAcceptance` has already approved. */
  async acceptCurrentView(
    context: ProjectRuntimeExecutionContext,
    run: AnalysisRun,
    result: AcceptedRunResult
  ): Promise<void> {
    const {view, saved, currentFiles, durationMs} = result;
    for (const document of saved) {
      const currentDocument = context.tracker
        .documents()
        .find((candidate) => candidate.uri === document.uri);
      if (currentDocument && !currentDocument.isDirty) {
        this.savedVersions.set(document.uri, document.version);
      }
    }
    this.appliedOverlays = new Map(currentFiles);
    this.view = view;
    this.acceptedRevision = run.revision;
    this.stale = false;
    this.error = undefined;
    this.lastUsed = Date.now();
    context.logger.verbose('analysis.accepted', {
      projectKey: this.association.key,
      revision: run.revision,
      generation: view.generation,
      components: view.components().length,
      ...(view.moduleResolutionFallbackCount !== undefined
        ? {moduleResolutionFallbackCount: view.moduleResolutionFallbackCount}
        : {}),
    });
    await this.logResources(context, view, durationMs);
  }

  sessionOptions(
    context: ProjectRuntimeExecutionContext
  ): DiscoveryOptions & {eagerness: 'lazy'} {
    const base = {
      currentDirectory: this.association.currentDirectory,
      eagerness: 'lazy' as const,
      retentionBound: 1,
      collectTiming: context.collectTiming(),
    };
    if (this.association.kind === 'configured') {
      return {
        ...base,
        mode: 'consumer',
        configFileName: this.association.configFileName!,
      };
    }
    return {
      ...base,
      mode: 'standalone',
      rootFiles: context.tracker
        .documents()
        .filter(
          (document) =>
            context.associations.get(document.uri) === this.association.key
        )
        .map((document) => document.fileName),
    };
  }

  private async logResources(
    context: ProjectRuntimeExecutionContext,
    view: RegistryView,
    durationMs: number
  ): Promise<void> {
    if (!context.collectTiming() || !this.session) {
      return;
    }
    const timing = await this.session.getTimingInfo();
    const memory = process.memoryUsage();
    context.logger.verbose('analysis.resources', {
      projectKey: this.association.key,
      durationMs,
      components: view.components().length,
      retainedViews: 1,
      overlayBytes: this.appliedOverlays
        .values()
        .reduce((total, text) => total + Buffer.byteLength(text), 0),
      requestCount: timing.totals.requestCount,
      bytesSent: timing.totals.bytesSent,
      bytesReceived: timing.totals.bytesReceived,
      roundTripMs: timing.totals.roundTripMs,
      serverTimeMs: timing.totals.serverTimeMs,
      transportOverheadMs: timing.totals.transportOverheadMs,
      sharedExtensionHostHeapUsed: memory.heapUsed,
      sharedExtensionHostRss: memory.rss,
    });
    context.logger.debug('analysis.timing', {
      projectKey: this.association.key,
      recentRequests: timing.recentRequests,
    });
  }
}
