import type {InputSubscription, ProjectWatches} from './project-watches.js';
import {
  affected,
  diskVersion,
  includesSource,
  sameInputs,
  sourceName,
  physicalPath,
} from './project-inputs.js';
import {transportFailed} from './transport.js';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {isAbsolute, relative, sep} from 'node:path';
import type {
  RegistryView,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import {
  ServerSynchronizationError,
  type PreparedNames,
  type ServerConnection,
  type ServerProject,
  type ServerProjectInputs,
  type StartupMarkupQuery,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {reportCoverage} from './coverage.js';
import type {EditorWork} from './work.js';
import {observeEdit, publishedEvidence, transition} from './editor-changes.js';
import {isSupported, type TrackedDocument} from './documents.js';
import {Uri, workspace} from 'vscode';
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
  current?(documents: readonly TrackedDocument[]): boolean;
  outdated?(documents: readonly TrackedDocument[]): string | undefined;
  clear(uris: Iterable<string>): void;
  publish(
    results: readonly TemplateAnalysisResult[],
    documents: readonly TrackedDocument[],
    retained?: readonly TrackedDocument[],
    restore?: ReadonlyMap<string, TemplateAnalysisResult['diagnostics']>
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

function manifestConsumers(documents: readonly TrackedDocument[]) {
  const files = new Map<string, string>();
  if (!workspace.isTrusted) return files;
  const local = (root: string, file: string) => {
    const path = relative(root, file);
    return (
      path &&
      !isAbsolute(path) &&
      !path.split(sep).some((part) => part === '..' || part === 'node_modules')
    );
  };
  for (const document of documents) {
    const uri = Uri.parse(document.uri);
    if (uri.scheme !== 'file') continue;
    const workspaceFolder = workspace.getWorkspaceFolder(uri);
    if (
      !workspaceFolder ||
      /\.d\.[cm]?ts$/i.test(document.fileName) ||
      !local(workspaceFolder.uri.fsPath, document.fileName) ||
      !existsSync(document.fileName)
    )
      continue;
    const root = physicalPath(workspaceFolder.uri.fsPath);
    if (local(root, physicalPath(document.fileName)))
      files.set(document.fileName, root);
  }
  return files;
}

function contributors(run: AnalysisRun): TrackedDocument[] {
  return [...run.versions.values()].filter(
    (doc) =>
      run.runtime.openFiles.has(doc.uri) || affected(run.runtime, doc.fileName)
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
  signal: AbortSignal,
  pendingNames?: PreparedNames,
  onEnrichment?: readonly string[]
) {
  signal.throwIfAborted();
  const initial = project.current();
  const results = await project.templates.analyzeFiles(
    files,
    {signal},
    pendingNames,
    onEnrichment
  );
  signal.throwIfAborted();
  const view = project.current();
  const expected = onEnrichment && view !== initial ? onEnrichment : files;
  if (
    !view ||
    results.length !== expected.length ||
    results.some(
      (result, index) =>
        result.fileName !== expected[index] || !matches(view, result)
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
      if (
        !(error instanceof ServerSynchronizationError) ||
        error.reason === 'association'
      )
        throw error;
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

export async function diskText(file: string, signal: AbortSignal) {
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
  startupReady?: (runtime: ProjectRuntime) => void;
  refreshDocument?: (uri: string) => void;
  watches: ProjectWatches | undefined;
  private readonly host: ServerHost;
  private readonly acceptance: RunAcceptance;
  private readonly logger: CoordinatorLogger;
  private readonly work: EditorWork | undefined;

  constructor(
    host: ServerHost,
    acceptance: RunAcceptance,
    logger: CoordinatorLogger,
    work?: EditorWork
  ) {
    this.host = host;
    this.acceptance = acceptance;
    this.logger = logger;
    this.work = work;
  }

  close(document: TrackedDocument, runtimes: Iterable<ProjectRuntime>): void {
    for (const runtime of runtimes) {
      if (runtime.resident && affected(runtime, document.fileName))
        runtime.restoreFiles.add(document.fileName);
    }
    this.host.output.clear([document.uri]);
  }

  invalidate(
    runtime: ProjectRuntime,
    document?: TrackedDocument,
    debounceMs = 0
  ): void {
    runtime.pendingEdit =
      document && observeEdit(runtime, document, debounceMs);
    runtime.acceptedRun?.controller.abort();
    runtime.acceptedRun = undefined;
    runtime.stale = true;
    this.host.output.clear(
      runtime.pendingEdit?.retainSiblings
        ? [runtime.pendingEdit.before.uri]
        : runtime.openFiles
    );
  }

  private current(run: AnalysisRun): boolean {
    return this.host.current() && this.acceptance.isCurrent(run);
  }

  /** A program first reveals its sources, then discovery can reveal more
   * inputs (for example decorator JavaScript). Apply the same admission
   * policy every time our knowledge of the contributors expands. */
  private admitInputs(
    run: AnalysisRun,
    inputs: ServerProjectInputs | undefined
  ) {
    const {runtime, revision, controller} = run;
    if (
      controller.signal.aborted ||
      runtime.revision !== revision ||
      !runtime.resident ||
      !this.host.current()
    )
      return false;
    runtime.candidateInputs = inputs;
    if (this.current(run)) return true;
    this.reconsider?.(runtime);
    return false;
  }

  /** Apply the same model check to early names, accepted features and
   * publication. Cross-project contributors can have different owners. */
  live(run: AnalysisRun, documents = contributors(run)) {
    if (!this.current(run)) return false;
    const {output} = this.host;
    if (!output.current || output.current(documents)) return true;
    const outdated = output.outdated?.(documents);
    if (outdated) this.refreshDocument?.(outdated);
    return false;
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
    documents: readonly TrackedDocument[],
    retained: readonly TrackedDocument[] = []
  ): PublicationResult['status'] {
    const {runtime} = run;
    const inputs = contributors(run);
    const checked = new Set(documents.map((doc) => doc.uri));
    // A substitution may have withdrawn all Problems during debounce.
    // Only the verified, unchanged owners can restore previous display data.
    const cleared = retained.filter(
      (doc) =>
        !runtime.pendingEdit?.retainSiblings ||
        doc.uri === runtime.pendingEdit.before.uri
    );
    const restore = cleared.length
      ? new Map(
          cleared.map((doc) => [
            doc.uri,
            runtime.published.get(doc.fileName)!.diagnostics,
          ])
        )
      : undefined;
    const outcome = this.host.output.publish(
      results,
      documents,
      inputs.filter((doc) => !checked.has(doc.uri)),
      restore
    );
    this.work?.publication(runtime, outcome.status, retained.length);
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

    const published = retained.length
      ? new Map(runtime.published)
      : new Map<string, ReturnType<typeof publishedEvidence>>();
    for (const [i, result] of results.entries())
      published.set(
        result.fileName,
        publishedEvidence(result, documents[i]!.text.length)
      );
    runtime.published = published;
    runtime.coverage = reportCoverage(
      this.logger,
      runtime.association.key,
      runtime.coverage,
      view,
      [...published.values()]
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

    const metadataOverlays = new Map(
      [...versions.values()].map((doc) => [doc.fileName, doc.text])
    );
    const expected = new Map(metadataOverlays);
    const hiddenModels = () =>
      workspace.textDocuments.filter(
        (doc) =>
          doc.isDirty &&
          isSupported(doc) &&
          !versions.has(doc.uri.toString(true))
      );
    const absent = new Set<string>();
    const diskVersions = new Map<string, string>();
    const disk = new Map<
      string,
      {text: string | undefined; version: string | undefined}
    >();
    for (const file of runtime.restoreFiles) {
      if (expected.has(file)) continue;
      const version = diskVersion(file);
      disk.set(file, {version, text: await diskText(file, signal)});
    }

    // A hidden model may become dirty between starting a lease and learning
    // its membership. Rebuild the disk expectations for each attempt, then
    // check the live models at admission before trusting the candidate.
    const hiddenAt = (file: string, models: ReturnType<typeof hiddenModels>) =>
      models.some(
        (doc) =>
          doc.fileName === file ||
          physicalPath(doc.fileName) === physicalPath(file)
      );
    function setDiskExpectations() {
      if (!disk.size) return;
      diskVersions.clear();
      const models = hiddenModels();
      for (const [file, {text, version}] of disk) {
        expected.delete(file);
        absent.delete(file);
        if (hiddenAt(file, models)) continue;
        if (text === undefined) absent.add(file);
        else {
          expected.set(file, text);
          if (version) {
            diskVersions.set(file, version);
            // After closing a linked tab a delayed save can still arrive
            // under the package's physical name.
            diskVersions.set(physicalPath(file), version);
          }
        }
      }
    }

    const resident = runtime.serverProject;
    const startupFiles = manifestConsumers(documents);
    const edit = runtime.pendingEdit;
    const priorInputs = edit && resident?.inputs();
    if (edit) edit.submitted = versions;
    const restored = new Map<string, string | undefined>();
    let pendingWatches: InputSubscription | undefined;
    let observingStartup = true;
    let startupMarkup: StartupMarkupQuery | undefined;
    // Install each candidate's path index before any membership query,
    // including the query that checks concurrent changes in other tabs.
    const watch = (inputs: ServerProjectInputs) => {
      if (sameInputs(pendingWatches?.inputs, inputs)) return;
      const next = this.watches?.retain(
        inputs,
        [...runtime.removedSources, ...runtime.externalSources],
        priorInputs,
        this.work?.counters(runtime)
      );
      pendingWatches?.dispose();
      pendingWatches = next;
    };
    const transfer = () => {
      const previous = runtime.watches;
      runtime.watches = pendingWatches;
      pendingWatches = undefined;
      previous?.dispose();
    };
    const options = {
      expected,
      metadataOverlays,
      absent,
      ...(edit && {
        documentEdit: {
          fileName: edit.before.fileName,
          previousText: edit.before.text,
          others: edit.otherSources,
          observation: signal,
          baseSnapshotId: edit.baseSnapshotId,
          beforeSyntaxRecovery: () => edit.beforeSyntaxRecovery(signal),
        },
      }),
      ...(runtime.resolutionChanges.size && {
        resolutionChanges: runtime.resolutionChanges,
      }),
      ...(runtime.structuralChange && {verifyRoots: runtime.restoreFiles}),
      ensureProgram: false,
      ...(startupFiles.size && {
        preloadManifests: {
          files: startupFiles,
          observe: (inputs: ServerProjectInputs) => {
            if (!observingStartup && runtime.acceptedRun !== run) return false;
            const current = runtime.serverProject?.inputs();
            const observed = current
              ? {
                  ...inputs,
                  ...(current.lookupDirectories && {
                    lookupDirectories: current.lookupDirectories,
                  }),
                  metadataFiles: [
                    ...new Set([
                      ...(current.metadataFiles ?? []),
                      ...(inputs.metadataFiles ?? []),
                    ]),
                  ],
                  resolutionFiles: [
                    ...new Set([
                      ...(current.resolutionFiles ?? []),
                      ...(inputs.resolutionFiles ?? []),
                    ]),
                  ],
                }
              : inputs;
            if (!this.admitInputs(run, observed)) return false;
            watch(observed);
            if (!observingStartup) transfer();
            return this.current(run);
          },
          ready: (query: StartupMarkupQuery) => {
            if (
              resident ||
              runtime.reactivating ||
              runtime.view ||
              !this.current(run)
            )
              return;
            startupMarkup = (file, offset, kind, signal) =>
              runtime.startupMarkup === startupMarkup && this.current(run)
                ? query(file, offset, kind, signal)
                : Promise.resolve(undefined);
            runtime.startupMarkup = startupMarkup;
            this.startupReady?.(runtime);
          },
        },
      }),
      inspectInputs: async (inputs: ServerProjectInputs) => {
        signal.throwIfAborted();
        if (inputs.sources !== priorInputs?.sources) watch(inputs);
        for (const file of runtime.removedSources) {
          if (expected.has(file) && !includesSource(inputs, file))
            throw new ServerSynchronizationError();
        }

        if (!this.admitInputs(run, inputs)) {
          throw new DOMException(
            'Contributors changed during admission',
            'AbortError'
          );
        }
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
        // A dirty model without a tab may have reached the server already.
        // Its text only vetoes a stale canonical acquisition. Never add it
        // to the overlay list, scope, tracked documents or publication.
        const hidden =
          edit && inputs.sources === priorInputs?.sources ? [] : hiddenModels();
        for (const file of disk.keys()) {
          const included = expected.has(file) || absent.has(file);
          if (included === hiddenAt(file, hidden)) {
            throw new ServerSynchronizationError(file);
          }
        }
        for (const document of hidden) {
          const source = sourceName(inputs, document.fileName);
          if (!source) continue;
          const text = document.getText();
          if (
            absent.has(source) ||
            (expected.has(source) && expected.get(source) !== text) ||
            (extra.has(source) && extra.get(source) !== text)
          )
            throw new ServerSynchronizationError(source);
          extra.set(source, text);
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
          setDiskExpectations();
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
        runtime.restoreFiles.size > 0 ||
          runtime.resolutionChanges.size > 0 ||
          runtime.reactivating,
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
        if (signal.aborted) return;
        const committed = project.inputs();
        const change = edit && transition(committed, edit);
        const stable =
          change?.stableInputs &&
          sameInputs(committed, priorInputs) &&
          // A committed lease can outlive a rejected or partial publication.
          // Only a fully published profile can justify keeping a sibling.
          committed?.ruleProfile?.key === runtime.acceptedProfileKey;
        if (committed && !stable) watch(committed);
        if (!this.admitInputs(run, committed)) return;
        // A resident's program has already changed. Own its observation
        // now, even when a new keystroke later cancels this rule pass.
        if (resident && !stable) transfer();
        const local = stable && change.impact !== 'shared';
        if (edit && !local) {
          this.host.output.clear(runtime.openFiles);
        }
        const initial = project.current();
        const required = edit?.prior.required;
        const changed =
          local && edit?.canReuseSiblings && required && required !== 'all'
            ? new Set([...required, ...change.files])
            : undefined;
        let checked = changed
          ? documents.filter((doc) => changed.has(doc.fileName))
          : documents;
        let pendingNames: PreparedNames | undefined;
        // The core matches each request against this exact prepared set.
        // The last document edited need not be the one asking for names.
        if (stable && initial && edit && checked.length) {
          const live = contributors(run);
          pendingNames = edit.names(
            () =>
              !runtime.deferred &&
              this.current(run) &&
              (runtime.pendingEdit === edit || runtime.acceptedRun === run) &&
              project.current() === initial &&
              !!this.host.output.current &&
              this.live(run, live)
          );
        }
        const {view, results} =
          initial && checked.length === 0
            ? {view: initial, results: []}
            : await analyzeScope(
                project,
                checked.map((doc) => doc.fileName),
                signal,
                pendingNames,
                checked === documents ? undefined : files
              );
        observingStartup = false;
        if (view !== initial) checked = documents;
        if (
          !this.current(run) ||
          !this.acceptance.canAccept(run, view) ||
          project.current() !== view
        )
          return;
        const retained =
          checked === documents
            ? []
            : documents.filter((doc) => !checked.includes(doc));
        const status = this.publish(run, view, results, checked, retained);
        if (status === 'rejected') return;

        // A partial display still needs the current input watches so any
        // subsequent edit can invalidate all findings that depend on it.
        for (const path of runtime.externalSources) {
          if (absent.has(path)) runtime.removedSources.add(path);
          else runtime.removedSources.delete(path);
        }
        runtime.diskVersions = diskVersions;
        runtime.externalSources.clear();
        if (!resident) transfer();
        runtime.pendingEdit = undefined;
        runtime.reactivating = false;
        runtime.restoreFiles.clear();
        runtime.structuralChange = false;
        runtime.hiddenChange = false;
        runtime.resolutionChanges.clear();
        runtime.serverProject = project;
        if (status === 'partial') return;
        runtime.view = view;
        runtime.acceptedRun = run;
        runtime.acceptedRevision = run.revision;
        const profile = committed?.ruleProfile;
        runtime.acceptedProfileKey = profile?.key;
        if (profile?.warning && runtime.profileWarning !== profile.warning)
          this.logger.normal('configuration.invalid', {
            projectKey: runtime.association.key,
            reason: profile.warning,
            fallback: 'default',
          });
        runtime.profileWarning = profile?.warning;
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
            strict: profile?.strict ?? false,
            ruleOverrides: profile ? Object.keys(profile.rules).length : 0,
            generation: view.generation,
            moduleResolutionFallbackCount: view.moduleResolutionFallbackCount,
            components: view.components().length,
          });
        }
      } finally {
        if (!resident && runtime.serverProject !== project)
          await project.dispose();
      }
    } catch (error) {
      if (
        edit &&
        error instanceof ServerSynchronizationError &&
        error.reason === 'association' &&
        this.current(run) &&
        !signal.aborted
      ) {
        this.reconsider?.(runtime);
      }
      throw error;
    } finally {
      observingStartup = false;
      if (runtime.startupMarkup === startupMarkup)
        runtime.startupMarkup = undefined;
      pendingWatches?.dispose();
      if (runtime.revision === run.revision) runtime.pendingEdit = undefined;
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
      !this.live(run)
    )
      return;
    const combined = AbortSignal.any([signal, run.controller.signal]);
    const result = await operation(project, combined);
    if (combined.aborted || !this.live(run) || runtime.acceptedRun !== run)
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
