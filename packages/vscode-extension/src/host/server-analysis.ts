import {transportFailed} from './transport.js';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import type {
  RegistryView,
  TemplateAnalysisResult,
} from '@ts7-lit-analyzer/analyzer-core';
import type {
  ServerConnection,
  ServerProject,
} from '@ts7-lit-analyzer/analyzer-core/server';
import {reportCoverage} from './coverage.js';
import type {TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {ProjectRuntime} from './project-runtime.js';
import type {
  AnalysisRun,
  DocumentVersions,
  RunAcceptance,
} from './run-acceptance.js';

export interface Publication {
  clear(uris: Iterable<string>): void;
  publish(
    results: readonly TemplateAnalysisResult[],
    documents: DocumentVersions
  ): boolean;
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

function matches(view: RegistryView, result: TemplateAnalysisResult) {
  return (
    view.snapshotId === result.snapshotId &&
    view.generation === result.generation &&
    view.project.id === result.projectId
  );
}

/** Later consumers may enrich new tags. Recheck earlier consumers on that final view. */
export async function analyzeScope(
  project: ServerProject,
  files: readonly string[],
  signal: AbortSignal
) {
  const results: TemplateAnalysisResult[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    results.push(await project.templates.analyzeFile(file, {signal}));
  }

  const view = project.current();
  if (!view) throw new Error('Project closed during analysis.');
  for (const [index, result] of results.entries()) {
    if (!matches(view, result)) {
      signal.throwIfAborted();
      results[index] = await project.templates.analyzeFile(result.fileName, {
        signal,
      });
    }
  }

  if (
    view !== project.current() ||
    results.some((result) => !matches(view, result))
  ) {
    throw new Error('Template results do not share a final generation.');
  }
  return {view, results};
}

function contributingFiles(view: RegistryView | undefined) {
  const files = new Set<string>();
  for (const component of view?.components() ?? []) {
    files.add(component.declarationEvidence.fileName);
    for (const registration of component.registrations)
      files.add(registration.fileName);
    for (const member of component.members)
      files.add(member.declaration.fileName);
  }
  return files;
}

export async function synchronizedProject(
  acquire: () => Promise<ServerProject>,
  expected: ReadonlyMap<string, string>,
  required: ReadonlySet<string>,
  signal: AbortSignal
): Promise<ServerProject> {
  for (const wait of [0, 25, 75, 150, 300]) {
    if (wait) await delay(wait, undefined, {signal});
    signal.throwIfAborted();
    const candidate = await acquire();
    let accepted = false;
    try {
      let contributors: Set<string> | undefined;
      let matches = true;
      for (const [file, text] of expected) {
        signal.throwIfAborted();
        const actual = await candidate.sourceText(file);
        if (actual === undefined && !required.has(file)) {
          // Unrelated tabs can belong to another project. Require text for
          // tracked sources identified by discovery even across projects.
          contributors ??= contributingFiles(candidate.current());
          if (!contributors.has(file)) continue;
        }
        if (actual !== text) {
          matches = false;
          break;
        }
      }
      signal.throwIfAborted();
      if (matches) {
        accepted = true;
        return candidate;
      }
    } finally {
      if (!accepted) await candidate.dispose();
    }
  }
  throw new Error(
    'TypeScript has not synchronized the project sources. Save or restart the TypeScript server.'
  );
}

export class ServerAnalysis {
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
    return this.request(() => this.analyze(run));
  }

  private publish(
    run: AnalysisRun,
    view: RegistryView,
    results: readonly TemplateAnalysisResult[]
  ): boolean {
    const {runtime, versions} = run;
    if (!this.host.output.publish(results, versions)) {
      this.logger.debug('analysis.publicationRejected', {
        projectKey: runtime.association.key,
        revision: run.revision,
        generation: view.generation,
      });
      return false;
    }

    runtime.coverage = reportCoverage(
      this.logger,
      runtime.association.key,
      runtime.coverage,
      view.issues,
      results
    );
    return true;
  }

  private async analyze(run: AnalysisRun): Promise<void> {
    const {
      runtime,
      versions,
      controller: {signal},
    } = run;
    const association = runtime.association.project;
    if (!association || !this.current(run)) return;

    await runtime.releaseSession();
    const files = [...versions.values()]
      .filter((doc) => runtime.openFiles.has(doc.uri))
      .map((doc) => doc.fileName);
    if (!files.length || !this.current(run)) return;

    const expected = new Map(
      [...versions.values()].map((doc) => [doc.fileName, doc.text])
    );
    for (const file of runtime.restoreFiles) {
      if (!expected.has(file)) {
        const saved = await readFile(file, {encoding: 'utf8', signal}).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return undefined;
          }
        );
        if (saved !== undefined)
          expected.set(file, saved.replace(/^\uFEFF/, ''));
      }
    }

    const project = await synchronizedProject(
      () =>
        this.host.connection.openProject(association, files, signal, {
          collectTiming: run.startedAt !== undefined,
        }),
      expected,
      new Set(files),
      signal
    );
    try {
      const {view, results} = await analyzeScope(project, files, signal);
      if (
        !this.current(run) ||
        !this.acceptance.canAccept(run, view) ||
        project.current() !== view
      )
        return;
      if (!this.publish(run, view, results)) {
        return;
      }

      runtime.restoreFiles.clear();
      runtime.serverProject = project;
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
      if (runtime.serverProject !== project) await project.dispose();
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
      const files = [...run.versions.values()]
        .filter((doc) => runtime.openFiles.has(doc.uri))
        .map((doc) => doc.fileName);
      const refreshed = await analyzeScope(project, files, combined);
      if (
        combined.aborted ||
        !this.current(run) ||
        project.current() !== updated ||
        refreshed.view !== updated
      )
        return;
      if (!this.publish(run, updated, refreshed.results)) {
        return;
      }

      runtime.view = updated;
    }
    return result;
  }
}
