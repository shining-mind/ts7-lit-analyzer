import type {RegistryView} from '@ts7-lit-analyzer/analyzer-core';

import type {DocumentTracker, TrackedDocument} from './documents.js';
import type {CoordinatorLogger} from './logging.js';
import type {ProjectRuntime} from './project-runtime.js';

export type DocumentVersions = ReadonlyMap<string, TrackedDocument>;

export interface AnalysisRun {
  runtime: ProjectRuntime;
  revision: number;
  versions: DocumentVersions;
  controller: AbortController;
  startedAt: number | undefined;
}

export interface RunAcceptanceOptions {
  tracker: Pick<DocumentTracker, 'documents'>;
  isDisposed(): boolean;
  owns(runtime: ProjectRuntime): boolean;
  logger: CoordinatorLogger;
}

/** Decides whether an analysis run and its candidate view remain current. */
export class RunAcceptance {
  private readonly tracker: Pick<DocumentTracker, 'documents'>;
  private readonly owns: RunAcceptanceOptions['owns'];
  private readonly isDisposed: () => boolean;
  private readonly logger: CoordinatorLogger;

  constructor(options: RunAcceptanceOptions) {
    this.tracker = options.tracker;
    this.isDisposed = options.isDisposed;
    this.owns = options.owns;
    this.logger = options.logger;
  }

  captureVersions(): DocumentVersions {
    return new Map(
      this.tracker.documents().map((document) => [document.uri, {...document}])
    );
  }

  canAccept(
    run: AnalysisRun,
    view: RegistryView | undefined
  ): view is RegistryView {
    const {runtime, revision, versions, controller} = run;
    if (!view || !this.isCurrent(run)) {
      this.logger.debug('analysis.rejected', {
        projectKey: runtime.association.key,
        revision,
        runtimeRevision: runtime.revision,
        viewGeneration: view?.generation,
        resident: runtime.resident,
        aborted: controller.signal.aborted,
        capturedVersions: [...versions.values()].map(({uri, version}) => ({
          uri,
          version,
        })),
        currentVersions: this.tracker.documents().map((document) => ({
          uri: document.uri,
          version: document.version,
          isDirty: document.isDirty,
        })),
      });
      return false;
    }
    if (
      runtime.view &&
      runtime.acceptedRevision === revision &&
      view.generation <= runtime.view.generation
    ) {
      this.logger.debug('analysis.generationRejected', {
        projectKey: runtime.association.key,
        revision,
        acceptedRevision: runtime.acceptedRevision,
        viewGeneration: view.generation,
        currentGeneration: runtime.view.generation,
      });
      return false;
    }
    return true;
  }

  isCurrent(run: AnalysisRun): boolean {
    const {runtime, revision, versions, controller} = run;
    return (
      !this.isDisposed() &&
      runtime.resident &&
      this.owns(runtime) &&
      runtime.revision === revision &&
      !controller.signal.aborted &&
      versions.size === this.tracker.documents().length &&
      this.tracker.documents().every((document) => {
        const captured = versions.get(document.uri);
        if (!captured || captured.isDirty !== document.isDirty) {
          return false;
        }
        return (
          captured.lifetime === document.lifetime &&
          captured.version === document.version &&
          captured.text === document.text
        );
      })
    );
  }

  handleFailure(run: AnalysisRun, error: unknown): void {
    const {runtime, revision, controller} = run;
    if (!this.isCurrent(run)) {
      this.logger.debug('analysis.cancelled', {
        aborted: controller.signal.aborted,
        projectKey: runtime.association.key,
        revision,
      });
    } else {
      runtime.error = error instanceof Error ? error.message : String(error);
      this.logger.error('analysis.failed', {
        projectKey: runtime.association.key,
        error: runtime.error,
      });
    }
  }
}
