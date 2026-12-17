import type {ProjectWatches} from './project-watches.js';
import {
  affected,
  diskVersion,
  includesSource,
  sourceName,
} from './project-inputs.js';
import {transportFailed} from './transport.js';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import type {
  RegistryView,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerSynchronizationError,
  type ServerConnection,
  type ServerProject,
  type ServerProjectInputs,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {reportCoverage} from './coverage.js';
import type {TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {ProjectRuntime} from './project-runtime.js';
import type {AnalysisRun, RunAcceptance} from './run-acceptance.js';

export type PublicationResult =
  | {status: 'accepted'}
  | {status: 'partial'; skippedDiagnostics: number}
  | {
      status: 'rejected';
      reason: 'untrackedResult' | 'missingDocument' | 'versionMismatch';
      fileName: string;
      uri?: string;
      expectedVersion?: number;
      currentVersion?: number;
    };

export interface Publication {
  clear(uris: Iterable<string>): void;
  publish(
    results: readonly TemplateAnalysisResult[],
    documents: readonly TrackedDocument[]
  ): PublicationResult;
}

export interface ServerHost {
  connection: ServerConnection;
  current(): boolean;
  disconnected(): void;
  output: Publication;
}

export type Feature<T> = (
  project: ServerProject,
  signal: AbortSignal
) => Promise<T>;

function consumers(run: AnalysisRun): TrackedDocument[] {
  return [...run.versions.values()].filter((doc) =>
    run.runtime.openFiles.has(doc.uri)
  );
}

function matches(view: RegistryView, result: TemplateAnalysisResult) {
  return (
    view.snapshotId === result.snapshotId &&
    view.generation === result.generation &&
    view.project.id === result.projectId
  );
}

/** The core enriches all receivers before running any consumer's rules. */
export async function analyzeScope(
  project: ServerProject,
  files: readonly string[],
  signal: AbortSignal
) {
  signal.throwIfAborted();
  const results = await project.templates.analyzeFiles(files, {signal});
  signal.throwIfAborted();
  const view = project.current();
  if (
    !view ||
    results.length !== files.length ||
    results.some(
      (result, index) =>
        result.fileName !== files[index] || !matches(view, result)
    ) ||
    project.current() !== view
  ) {
    throw new Error('Template results do not share a final generation.');
  }
  return {view, results};
}

export async function synchronizedProject(
  acquire: (ensureProgram: boolean) => Promise<ServerProject>,
  signal: AbortSignal,
  external = false,
  onLag?: (file: string) => Promise<void>
): Promise<ServerProject> {
  const delays = external
    ? [0, 50, 100, 200, 400, 800, 1200, 1600]
    : [0, 25, 75, 150, 300];
  const requested = new Set<string>();
  for (const [attempt, wait] of delays.entries()) {
    if (wait) await delay(wait, undefined, {signal});
    signal.throwIfAborted();
    try {
      return await acquire(external && attempt > 0);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof ServerSynchronizationError)) throw error;
      // Allow ordinary server notifications to catch up first. Several
      // dependencies may lag on the same refresh. Ask at most once per file.
      const file = error.fileName;
      if (
        onLag &&
        file &&
        attempt >= 4 &&
        attempt + 1 < delays.length &&
        !requested.has(file)
      ) {
        requested.add(file);
        await onLag(file);
      }
    }
  }
  throw new ServerSynchronizationError();
}

async function diskText(file: string, signal: AbortSignal) {
  try {
    return (await readFile(file, {encoding: 'utf8', signal})).replace(
      /^\uFEFF/,
      ''
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export class ServerAnalysis {
  reconsider?: (runtime: ProjectRuntime) => void;
  refreshDocument?: (uri: string) => void;
  watches: ProjectWatches | undefined;
  private readonly host: ServerHost;
  private readonly acceptance: RunAcceptance;
  private readonly logger: CoordinatorLogger;

  constructor(
    host: ServerHost,
    acceptance: RunAcceptance,
    logger: CoordinatorLogger
  ) {
    this.host = host;
    this.acceptance = acceptance;
    this.logger = logger;
  }

  close(document: TrackedDocument, runtimes: Iterable<ProjectRuntime>): void {
    for (const runtime of runtimes) {
      if (runtime.resident && affected(runtime, document.fileName))
        runtime.restoreFiles.add(document.fileName);
    }
    this.host.output.clear([document.uri]);
  }

  invalidate(runtime: ProjectRuntime): void {
    runtime.acceptedRun?.controller.abort();
    runtime.acceptedRun = undefined;
    runtime.stale = true;
    this.host.output.clear(runtime.openFiles);
  }

  private current(run: AnalysisRun): boolean {
    return this.host.current() && this.acceptance.isCurrent(run);
  }

  private async request<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (transportFailed(error) && this.host.current())
        this.host.disconnected();
      throw error;
    }
  }

  execute(run: AnalysisRun): Promise<void> {
    return this.request(() => this.analyze(run)).finally(() => {
      if (
        !run.runtime.controller ||
        run.runtime.controller === run.controller
      ) {
        run.runtime.candidateInputs = undefined;
      }
    });
  }

  private publish(
    run: AnalysisRun,
    view: RegistryView,
    results: readonly TemplateAnalysisResult[],
    documents: readonly TrackedDocument[]
  ): PublicationResult['status'] {
    const {runtime} = run;
    const outcome = this.host.output.publish(results, documents);
    if (outcome.status === 'rejected') {
      this.logger.debug('analysis.publicationRejected', {
        projectKey: runtime.association.key,
        revision: run.revision,
        generation: view.generation,
        ...outcome,
      });
      if (outcome.uri && this.current(run)) this.refreshDocument?.(outcome.uri);
      return outcome.status;
    }
    if (outcome.status === 'partial') {
      runtime.stale = true;
      runtime.acceptedRun = undefined;
      this.logger.normal('analysis.publicationPartial', {
        projectKey: runtime.association.key,
        skippedDiagnostics: outcome.skippedDiagnostics,
      });
      return outcome.status;
    }

    runtime.coverage = reportCoverage(
      this.logger,
      runtime.association.key,
      runtime.coverage,
      view.issues,
      results
    );
    return outcome.status;
  }

  private async analyze(run: AnalysisRun): Promise<void> {
    const {
      runtime,
      versions,
      controller: {signal},
    } = run;
    const association = runtime.association.project;
    if (!association || !this.current(run)) return;

    runtime.acceptedRun = undefined;
    const documents = consumers(run);
    const files = documents.map((doc) => doc.fileName);
    if (!files.length || !this.current(run)) return;

    const expected = new Map(
      [...versions.values()].map((doc) => [doc.fileName, doc.text])
    );
    const absent = new Set<string>();
    const diskVersions = new Map<string, string>();
    for (const file of runtime.restoreFiles) {
      if (!expected.has(file)) {
        const version = diskVersion(file);
        const saved = await diskText(file, signal);
        if (version && saved !== undefined) {
          diskVersions.set(file, version);
        }
        if (saved !== undefined) expected.set(file, saved);
        else absent.add(file);
      }
    }

    const resident = runtime.serverProject;
    const restored = new Map<string, string | undefined>();
    let pendingWatches: {dispose(): void} | undefined;
    const options = {
      expected,
      absent,
      ...(runtime.structuralChange && {verifyRoots: runtime.restoreFiles}),
      ensureProgram: false,
      inspectInputs: async (inputs: ServerProjectInputs) => {
        signal.throwIfAborted();
        for (const file of runtime.removedSources) {
          if (expected.has(file) && !includesSource(inputs, file))
            throw new ServerSynchronizationError();
        }

        runtime.candidateInputs = inputs;
        if (!this.current(run)) {
          if (runtime.revision === run.revision && runtime.resident)
            this.reconsider?.(runtime);
          throw new DOMException(
            'Contributors changed during admission',
            'AbortError'
          );
        }
        const watches = this.watches?.retain(inputs, [
          ...runtime.removedSources,
          ...runtime.externalSources,
        ]);
        pendingWatches?.dispose();
        pendingWatches = watches;
        const extra = new Map<string, string | undefined>();
        for (const [file, text] of expected) {
          const canonical = sourceName(inputs, file);
          if (canonical && canonical !== file) {
            extra.set(canonical, text);
          }
        }
        for (const file of absent) {
          const canonical = sourceName(inputs, file);
          if (canonical) {
            extra.set(canonical, undefined);
          }
        }
        if (!runtime.reactivating) {
          return extra;
        }
        // An evicted runtime held no subscriptions. Reconcile from disk
        // before a new lease can publish, even if a notification was missed.
        const paths = [...inputs.sources, ...inputs.extendedConfigs];
        if (inputs.configFileName) {
          paths.push(inputs.configFileName);
        }
        for (let index = 0; index < paths.length; index += 16) {
          signal.throwIfAborted();
          await Promise.all(
            paths.slice(index, index + 16).map(async (file) => {
              if (expected.has(file) || absent.has(file) || extra.has(file)) {
                return;
              }
              if (!restored.has(file)) {
                restored.set(file, await diskText(file, signal));
              }
              extra.set(file, restored.get(file));
            })
          );
        }
        return extra;
      },
      collectTiming: run.startedAt !== undefined,
      isCurrent: () => this.current(run),
    };

    try {
      const project = await synchronizedProject(
        async (ensureProgram) => {
          options.ensureProgram = ensureProgram;
          if (resident) {
            await this.host.connection.refreshProject(
              resident,
              files,
              signal,
              options
            );
            return resident;
          }
          return this.host.connection.openProject(
            association,
            files,
            signal,
            options
          );
        },
        signal,
        runtime.restoreFiles.size > 0 || runtime.reactivating,
        async (file) => {
          if (
            !this.current(run) ||
            (!runtime.externalSources.has(file) && !restored.has(file)) ||
            absent.has(file)
          )
            return;
          if ([...versions.values()].some((doc) => doc.fileName === file))
            return;
          await this.watches?.loadContributor(file);
        }
      );
      try {
        if (!this.current(run)) {
          return;
        }
        const committed = project.inputs();
        if (committed?.metadataFiles?.length) {
          const watches = this.watches?.retain(committed, [
            ...runtime.removedSources,
            ...runtime.externalSources,
            ...committed.metadataFiles,
          ]);
          pendingWatches?.dispose();
          pendingWatches = watches;
          runtime.candidateInputs = committed;
        }
        const {view, results} = await analyzeScope(project, files, signal);
        if (
          !this.current(run) ||
          !this.acceptance.canAccept(run, view) ||
          project.current() !== view
        )
          return;
        const status = this.publish(run, view, results, documents);
        if (status === 'rejected') return;

        // A partial display still needs the current input watches so any
        // subsequent edit can invalidate all findings that depend on it.
        for (const path of runtime.externalSources) {
          if (absent.has(path)) runtime.removedSources.add(path);
          else runtime.removedSources.delete(path);
        }
        runtime.diskVersions = diskVersions;
        runtime.externalSources.clear();
        runtime.watches?.dispose();
        runtime.watches = pendingWatches;
        pendingWatches = undefined;
        runtime.reactivating = false;
        runtime.restoreFiles.clear();
        runtime.structuralChange = false;
        runtime.serverProject = project;
        if (status === 'partial') return;
        runtime.view = view;
        runtime.acceptedRun = run;
        runtime.acceptedRevision = run.revision;
        runtime.error = undefined;
        runtime.stale = false;
        if (run.startedAt !== undefined) {
          this.logger.verbose('analysis.resources', {
            projectKey: runtime.association.key,
            retainedViews: 1,
            openFiles: files.length,
            sharedExtensionHostHeapUsed: process.memoryUsage().heapUsed,
          });
          this.logger.verbose('analysis.accepted', {
            projectKey: runtime.association.key,
            revision: run.revision,
            durationMs: performance.now() - run.startedAt,
            generation: view.generation,
            moduleResolutionFallbackCount: view.moduleResolutionFallbackCount,
            components: view.components().length,
          });
        }
      } finally {
        if (!resident && runtime.serverProject !== project)
          await project.dispose();
      }
    } finally {
      pendingWatches?.dispose();
    }
  }

  feature<T>(
    runtime: ProjectRuntime,
    signal: AbortSignal,
    operation: Feature<T>
  ): Promise<T | undefined> {
    return this.request(() => this.interactive(runtime, signal, operation));
  }

  private async interactive<T>(
    runtime: ProjectRuntime,
    signal: AbortSignal,
    operation: Feature<T>
  ): Promise<T | undefined> {
    const {acceptedRun: run, serverProject: project, view} = runtime;
    if (
      !project ||
      !view ||
      project.current() !== view ||
      !run ||
      runtime.stale ||
      signal.aborted ||
      !this.current(run)
    )
      return;
    const combined = AbortSignal.any([signal, run.controller.signal]);
    const result = await operation(project, combined);
    if (combined.aborted || !this.current(run) || runtime.acceptedRun !== run)
      return;
    const updated = project.current();
    if (
      !updated ||
      updated.snapshotId !== view.snapshotId ||
      updated.project.id !== view.project.id
    )
      return;
    if (updated !== view) {
      const documents = consumers(run);
      const files = documents.map((doc) => doc.fileName);
      const refreshed = await analyzeScope(project, files, combined);
      if (
        combined.aborted ||
        !this.current(run) ||
        project.current() !== updated ||
        refreshed.view !== updated
      )
        return;
      if (
        this.publish(run, updated, refreshed.results, documents) !== 'accepted'
      ) {
        return;
      }

      runtime.view = updated;
    }
    return result;
  }
}
