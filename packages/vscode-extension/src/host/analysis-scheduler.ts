import type {LazyRegistrySession} from '@ts7-lit-analyzer/analyzer-core';

import type {CoordinatorLogger} from './logging.js';
import type {ProjectRuntime} from './project-runtime.js';

export interface AnalysisSchedulerSettings {
  trigger: 'onType' | 'onSave';
  debounceMs: number;
  maxWaitMs: number;
}

export interface AnalysisSchedulerOptions {
  settings(): AnalysisSchedulerSettings;
  isDisposed(): boolean;
  execute(runtime: ProjectRuntime): Promise<void>;
  logger: CoordinatorLogger;
}

/**
 * Schedules per-runtime revisions and serializes session mutations. Applies
 * immediate and save-driven runs, debounce, and maximum wait; result acceptance
 * remains `RunAcceptance`'s responsibility.
 */
export class AnalysisScheduler {
  /** Serializes session mutations and disposal across all resident projects. */
  private mutationQueue: Promise<void> = Promise.resolve();

  private readonly settings: () => AnalysisSchedulerSettings;
  private readonly isDisposed: () => boolean;
  private readonly execute: (runtime: ProjectRuntime) => Promise<void>;
  private readonly logger: CoordinatorLogger;

  constructor(options: AnalysisSchedulerOptions) {
    this.settings = options.settings;
    this.isDisposed = options.isDisposed;
    this.execute = options.execute;
    this.logger = options.logger;
  }

  schedule(runtime: ProjectRuntime, immediate: boolean): void {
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
    runtime.pending = true;
    runtime.due = immediate;
    if (immediate || this.settings().trigger === 'onSave') {
      this.clearTimers(runtime);
      this.enqueue(runtime);
      return;
    }
    if (!runtime.maxWaitTimer) {
      runtime.maxWaitTimer = setTimeout(() => {
        runtime.maxWaitTimer = undefined;
        runtime.due = true;
        this.enqueue(runtime);
      }, this.settings().maxWaitMs);
    }
    if (runtime.debounceTimer) {
      clearTimeout(runtime.debounceTimer);
    }
    runtime.debounceTimer = setTimeout(() => {
      runtime.debounceTimer = undefined;
      runtime.due = true;
      this.enqueue(runtime);
    }, this.settings().debounceMs);
  }

  enqueue(runtime: ProjectRuntime): void {
    if (this.isDisposed() || !runtime.resident) {
      return;
    }
    this.clearTimers(runtime);
    this.appendMutation(() => this.execute(runtime), {
      projectKey: runtime.association.key,
    });
  }

  disposeSession(session: LazyRegistrySession): void {
    this.appendMutation(() => session.dispose(), {operation: 'dispose'});
  }

  serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(operation);
    this.mutationQueue = result.then(
      () => {},
      () => {}
    );
    return result;
  }

  async settled(): Promise<void> {
    await this.mutationQueue;
  }

  async idle(runtimes: ReadonlyMap<string, ProjectRuntime>): Promise<void> {
    while (
      !this.isDisposed() &&
      runtimes.values().some((runtime) => runtime.pending || runtime.controller)
    ) {
      for (const runtime of runtimes.values()) {
        if (runtime.pending && runtime.resident) {
          this.clearTimers(runtime);
          runtime.due = true;
          this.enqueue(runtime);
        }
      }
      await this.settled();
    }
  }

  private appendMutation(
    operation: () => Promise<void>,
    fields: Readonly<Record<string, unknown>>
  ): void {
    this.mutationQueue = this.mutationQueue.then(operation).catch((error) => {
      this.logger.error('scheduler.mutationFailed', {
        ...fields,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  clearTimers(runtime: ProjectRuntime): void {
    if (runtime.debounceTimer) {
      clearTimeout(runtime.debounceTimer);
      runtime.debounceTimer = undefined;
    }
    if (runtime.maxWaitTimer) {
      clearTimeout(runtime.maxWaitTimer);
      runtime.maxWaitTimer = undefined;
    }
  }
}
