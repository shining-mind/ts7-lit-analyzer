import type {LazyRegistrySession} from '@ts7-lit-analyzer/analyzer-core';

import {ProjectWorkQueue} from './project-work-queue.js';
import type {CoordinatorLogger} from './logging.js';
import type {PendingAnalysis, ProjectRuntime} from './project-runtime.js';

export interface AnalysisSchedulerSettings {
  trigger: 'onType' | 'onSave';
  debounceMs: number;
  maxWaitMs: number;
}

export interface AnalysisSchedulerOptions {
  settings(): AnalysisSchedulerSettings;
  independent?(runtime: ProjectRuntime, admission: boolean): boolean;
  isDisposed(): boolean;
  execute(runtime: ProjectRuntime, request: PendingAnalysis): Promise<void>;
  logger: CoordinatorLogger;
}

/**
 * Schedules per-runtime revisions and serializes session mutations. Applies
 * immediate and save-driven runs, debounce, and maximum wait; result acceptance
 * remains `RunAcceptance`'s responsibility.
 */
export class AnalysisScheduler {
  private readonly work: ProjectWorkQueue;

  private readonly settings: () => AnalysisSchedulerSettings;
  private readonly isDisposed: () => boolean;
  private readonly execute: AnalysisSchedulerOptions['execute'];
  private readonly logger: CoordinatorLogger;

  constructor(options: AnalysisSchedulerOptions) {
    this.work = new ProjectWorkQueue(options.independent ?? (() => false));
    this.settings = options.settings;
    this.isDisposed = options.isDisposed;
    this.execute = options.execute;
    this.logger = options.logger;
  }

  schedule(
    runtime: ProjectRuntime,
    immediate: boolean,
    source: 'editor' | 'disk' = 'editor'
  ): void {
    if (this.isDisposed() || !runtime.resident) {
      return;
    }

    runtime.revision += 1;
    this.logger.debug('analysis.scheduled', {
      projectKey: runtime.association.key,
      revision: runtime.revision,
      immediate,
    });

    runtime.controller?.abort();
    runtime.stale = true;
    runtime.pending ??= {due: false};
    const request = runtime.pending;
    if (request.due) {
      return;
    }

    const settings = this.settings();
    if (immediate || (source === 'editor' && settings.trigger === 'onSave')) {
      this.promote(runtime, request);
      return;
    }

    const promote = () => this.promote(runtime, request);
    request.cancelMaxWait ??= this.arm(promote, settings.maxWaitMs);
    request.cancelDebounce?.();
    // A disk replacement can emit several events even under onSave.
    // Share the due request and its original maximum wait with editor work.
    request.cancelDebounce = this.arm(
      promote,
      source === 'disk' ? 75 : settings.debounceMs
    );
  }

  promote(runtime: ProjectRuntime, request = runtime.pending): void {
    if (
      !request ||
      runtime.pending !== request ||
      request.due ||
      this.isDisposed() ||
      !runtime.resident
    ) {
      return;
    }

    request.due = true;
    this.clearTimers(request);
    const current = () =>
      runtime.pending === request && runtime.resident && !this.isDisposed();
    const admission = this.work.run(
      async () => {
        if (!current()) return;
        const revision = runtime.revision;
        try {
          await this.execute(runtime, request);
        } catch (error) {
          if (runtime.pending === request) runtime.pending = undefined;
          throw error;
        }
        if (runtime.pending === request && runtime.revision === revision)
          runtime.pending = undefined;
      },
      runtime,
      current
    );
    this.report(admission, {projectKey: runtime.association.key});
  }

  cancel(runtime: ProjectRuntime): void {
    if (runtime.pending) {
      this.clearTimers(runtime.pending);
      runtime.pending = undefined;
      // The cancelled admission may have been waiting for an eviction.
      this.work.recheck();
    }
  }

  retire(runtime: ProjectRuntime): void {
    this.report(
      this.work.retire(() => runtime.release()),
      {operation: 'retire', projectKey: runtime.association.key}
    );
  }

  disposeSession(session: LazyRegistrySession): void {
    this.report(
      this.serialize(() => session.dispose()),
      {operation: 'dispose'}
    );
  }

  serialize<T>(
    operation: () => Promise<T>,
    runtime?: ProjectRuntime
  ): Promise<T> {
    return this.work.run(operation, runtime);
  }

  settled(): Promise<void> {
    return this.work.settled();
  }

  async idle(runtimes: ReadonlyMap<string, ProjectRuntime>): Promise<void> {
    while (
      !this.isDisposed() &&
      runtimes.values().some((runtime) => runtime.pending || runtime.controller)
    ) {
      for (const runtime of runtimes.values()) {
        this.promote(runtime);
      }

      await this.settled();
    }
  }

  private report(
    operation: Promise<void>,
    fields: Readonly<Record<string, unknown>>
  ): void {
    void operation.catch((error) => {
      this.logger.error('scheduler.mutationFailed', {
        ...fields,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  private arm(callback: () => void, delay: number): () => void {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  }

  private clearTimers(request: PendingAnalysis): void {
    request.cancelDebounce?.();
    request.cancelMaxWait?.();
    delete request.cancelDebounce;
    delete request.cancelMaxWait;
  }
}
